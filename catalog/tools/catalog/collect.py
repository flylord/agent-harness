#!/usr/bin/env python3
"""Collect catalog facts (compose, versions, ports, addresses) for local projects."""
import argparse
import json
import os
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

import yaml

ROOT = Path("/home/flylord/projects")
CACHE = ROOT / "agent-harness/catalog/project_docs/project_catalog/.data/projects.json"
SELF = "agent-harness"
MAX_DEPTH = 3
SKIP_DIRS = {"node_modules", "vendor", ".git", "mariadb", "mysql", "solr", "qdrant",
             "storage", "logs", "dist", "build", ".idea", ".vscode", ".venv", "venv",
             "__pycache__", ".next", ".cache", "coverage", ".pytest_cache"}
SECRET_WORDS = ("PASSWORD", "PASS", "SECRET", "TOKEN", "KEY")
KNOWN = {
    "@nestjs/core", "react", "react-dom", "react-native", "expo", "vite", "next", "nuxt",
    "vue", "svelte", "@angular/core", "typeorm", "prisma", "@prisma/client", "mongoose",
    "sequelize", "express", "fastify", "typescript", "tailwindcss", "electron",
    "@tanstack/react-query", "@modelcontextprotocol/sdk", "@anthropic-ai/sdk", "openai",
    "php", "symfony/framework-bundle", "laravel/framework", "doctrine/orm", "twig/twig",
    "slim/slim", "wordpress", "django", "fastapi", "flask", "sqlalchemy", "pytest",
    "playwright", "scrapy", "anthropic",
}
THIRD_PARTY = ("github.com", "githubusercontent.com", "npmjs", "googleapis.com", "gstatic.com",
               "cloudflare", "jsdelivr", "unpkg.com", "w3.org", "schema.org", "example.com",
               "example.org", "docker.com", "docker.io", "packagist.org", "pypi.org",
               "python.org", "nodejs.org", "mozilla.org", "wikipedia.org", "anthropic.com",
               "claude.ai", "openai.com", "google.com", "microsoft.com", "apple.com",
               "stackoverflow.com", "yarnpkg.com", "getcomposer.org", "php.net", "mariadb",
               "mysql.com", "postgresql.org", "apache.org", "readthedocs", "shields.io",
               "fonts.", "localhost", "127.0.0.1", "0.0.0.0", "nestjs.com", "reactjs.org",
               "react.dev", "vitejs.dev", "typeorm.io", "mailpit", "qdrant.tech")
URL_RE = re.compile(r"(?:https?://)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:net|com|rs|org|io|dev|app|me|eu|info|biz|co|tech|online|site|xyz|cloud|ba|hr|de))\b", re.I)
VAR_RE = re.compile(r"\$\{(\w+)(?::?-([^}]*))?\}|\$(\w+)")


def walk(project: Path, depth: int = MAX_DEPTH):
    """Yield files under project to the given depth, skipping SKIP_DIRS."""
    for dirpath, dirnames, filenames in os.walk(project):
        rel = Path(dirpath).relative_to(project)
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS and not (
            len(rel.parts) >= depth)]
        for f in filenames:
            yield Path(dirpath) / f


def rel(project: Path, p: Path) -> str:
    return str(p.relative_to(project))


def parse_env_file(p: Path) -> dict[str, str]:
    out = {}
    try:
        lines = p.read_text(errors="replace").splitlines()
    except OSError:
        return out
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.removeprefix("export ").strip()
        out[k] = v.split(" #")[0].strip().strip("'\"")
    return out


def load_env(dirpath: Path) -> dict[str, str]:
    env = parse_env_file(dirpath / ".env.example")
    env.update(parse_env_file(dirpath / ".env"))
    return env


def interpolate(value: str, env: dict) -> str | None:
    missing = False

    def sub(m):
        nonlocal missing
        name = m.group(1) or m.group(3)
        if env.get(name):
            return env[name]
        if m.group(2) is not None:
            return m.group(2)
        missing = True
        return ""

    out = VAR_RE.sub(sub, str(value))
    return None if missing else out


def is_secret(key: str) -> bool:
    k = key.upper()
    return any(w in k for w in SECRET_WORDS)


def _port_num(s: str | None) -> list[int] | None:
    if s is None or s == "":
        return None
    s = s.split("/")[0]
    if "-" in s:
        a, b = s.split("-", 1)
        return list(range(int(a), int(b) + 1))
    return [int(s)]


def parse_ports(entry, env: dict) -> list[dict]:
    if isinstance(entry, dict):
        host = entry.get("published")
        host = interpolate(str(host), env) if host is not None else None
        target = interpolate(str(entry.get("target", "")), env)
        raw = json.dumps(entry)
        h = _port_num(host)
        return [{"host": h[0] if h else None, "container": int(target) if target else None, "raw": raw}]
    raw = str(entry)
    parts = re.split(r":(?![^{]*\})", raw)
    container_raw = parts[-1]
    host_raw = parts[-2] if len(parts) >= 2 else None
    container = _port_num(interpolate(container_raw, env)) or [None]
    if host_raw is None:
        return [{"host": None, "container": x, "raw": raw} for x in container]
    try:
        host = _port_num(interpolate(host_raw, env))
    except ValueError:
        host = None
    if host is None:
        return [{"host": None, "container": x, "raw": raw} for x in container]
    if len(container) == len(host):
        return [{"host": h, "container": x, "raw": raw} for h, x in zip(host, container)]
    return [{"host": h, "container": container[0], "raw": raw} for h in host]


def compose_files(project: Path) -> list[Path]:
    return sorted(p for p in walk(project) if re.fullmatch(r"(docker-)?compose[\w.-]*\.ya?ml", p.name))


def scan_compose(project: Path) -> tuple[list[dict], list[str]]:
    services, errors = [], []
    for f in compose_files(project):
        try:
            doc = yaml.safe_load(f.read_text(errors="replace")) or {}
        except yaml.YAMLError as e:
            errors.append(f"{rel(project, f)}: {str(e).splitlines()[0]}")
            continue
        if not isinstance(doc, dict) or not isinstance(doc.get("services"), dict):
            continue
        env = load_env(f.parent)
        for name, svc in doc["services"].items():
            svc = svc or {}
            ports = []
            for entry in svc.get("ports") or []:
                try:
                    ports.extend(parse_ports(entry, env))
                except ValueError:
                    ports.append({"host": None, "container": None, "raw": str(entry)})
            image = svc.get("image")
            build = svc.get("build")
            services.append({
                "file": rel(project, f),
                "service": name,
                "image": interpolate(image, env) if image else None,
                "build": build if isinstance(build, str) else (build or {}).get("dockerfile") or ((build or {}).get("context") if build else None),
                "ports": ports,
            })
    return services, errors


def compose_port_keys(project: Path) -> set[str]:
    keys = set()
    for f in compose_files(project):
        try:
            keys |= {m.group(1) or m.group(3) for m in VAR_RE.finditer(f.read_text(errors="replace"))}
        except OSError:
            pass
    return keys


def _manifest(project: Path, p: Path) -> dict | None:
    try:
        text = p.read_text(errors="replace")
    except OSError:
        return None
    deps, name, kind = {}, None, None
    if p.name in ("package.json", "composer.json"):
        try:
            doc = json.loads(text)
        except json.JSONDecodeError:
            return None
        if not isinstance(doc, dict):
            return None
        kind = "npm" if p.name == "package.json" else "composer"
        name = doc.get("name")
        keys = ("dependencies", "devDependencies") if kind == "npm" else ("require", "require-dev")
        for k in keys:
            for pkg, ver in (doc.get(k) or {}).items():
                if pkg in KNOWN:
                    deps[pkg] = ver
    elif p.name == "requirements.txt":
        kind = "python"
        for line in text.splitlines():
            m = re.match(r"\s*([A-Za-z0-9_.-]+)\s*([=<>~!]=?\s*[\w.*]+)?", line)
            if m and m.group(1).lower() in KNOWN:
                deps[m.group(1).lower()] = (m.group(2) or "").replace(" ", "")
    elif p.name == "pyproject.toml":
        kind = "python"
        for m in re.finditer(r"[\"']([A-Za-z0-9_.-]+)\s*([=<>~!]=?[\w.*]+)?", text):
            if m.group(1).lower() in KNOWN:
                deps[m.group(1).lower()] = m.group(2) or ""
    else:
        return None
    return {"file": rel(project, p), "kind": kind, "name": name, "deps": deps}


def scan_manifests(project: Path) -> list[dict]:
    names = {"package.json", "composer.json", "requirements.txt", "pyproject.toml"}
    out = [m for p in sorted(walk(project)) if p.name in names and (m := _manifest(project, p))]
    return out


def scan_dev_ports(project: Path) -> list[dict]:
    skip = compose_port_keys(project)
    out = []
    for p in sorted(walk(project)):
        r = rel(project, p)
        svc = str(Path(r).parent) if str(Path(r).parent) != "." else project.name
        if p.name.startswith(".env"):
            for k, v in parse_env_file(p).items():
                if (k == "PORT" or k.endswith("_PORT")) and k not in skip and v.isdigit():
                    out.append({"file": r, "service": f"{svc} ({k})", "port": int(v)})
        elif p.name == "package.json":
            try:
                scripts = (json.loads(p.read_text(errors="replace")) or {}).get("scripts") or {}
            except (json.JSONDecodeError, AttributeError):
                continue
            for sname, cmd in scripts.items():
                for m in re.finditer(r"(?:--port|-p)[ =](\d{2,5})\b", str(cmd)):
                    out.append({"file": r, "service": f"{svc} (npm {sname})", "port": int(m.group(1))})
        elif re.fullmatch(r"vite\.config\.[mc]?[jt]s", p.name):
            for m in re.finditer(r"\bport\s*:\s*(\d{2,5})", p.read_text(errors="replace")):
                out.append({"file": r, "service": f"{svc} (vite)", "port": int(m.group(1))})
    seen, uniq = set(), []
    for d in out:
        key = (d["file"], d["port"])
        if key not in seen:
            seen.add(key)
            uniq.append(d)
    return uniq


def _url_sources(project: Path):
    for p in sorted(walk(project, MAX_DEPTH + 2)):
        r = rel(project, p)
        parts = Path(r).parts
        if (parts[0] == "scripts" or p.name.startswith(".env") or p.name == "ecosystem.config.js"
                or p.suffix in (".tpl", ".stpl") or p.name.startswith("README")
                or (parts[0] == ".project_docs" and p.suffix == ".md")):
            yield p, r


def scan_urls(project: Path) -> list[dict]:
    out, seen = [], set()
    for p, r in _url_sources(project):
        try:
            text = p.read_text(errors="replace")
        except OSError:
            continue
        if p.name.startswith(".env"):
            text = "\n".join(f"{k}={v}" for k, v in parse_env_file(p).items() if not is_secret(k))
        for m in URL_RE.finditer(text):
            host = m.group(1).lower()
            if any(t in host for t in THIRD_PARTY) or re.search(r"\.(js|ts|json|md|php|py|sh|yml|yaml|css|html|txt)$", host):
                continue
            if (host, r) not in seen:
                seen.add((host, r))
                out.append({"url": host, "file": r})
    return out


def git_info(project: Path) -> dict | None:
    if not (project / ".git").exists():
        return None
    try:
        out = subprocess.run(["git", "-C", str(project), "log", "-1", "--format=%cs"],
                             capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        out = ""
    return {"last_commit": out or None}


def collect(project: Path) -> dict:
    compose, errors = scan_compose(project)
    manifests = scan_manifests(project)
    readme = next((p.name for p in sorted(project.glob("README*"))), None)
    return {
        "name": project.name,
        "path": str(project),
        "git": git_info(project),
        "has_project_docs": (project / ".project_docs").is_dir(),
        "readme": readme,
        "compose": compose,
        "manifests": manifests,
        "dev_ports": scan_dev_ports(project),
        "urls": scan_urls(project),
        "errors": errors,
        "skipped": None if compose or manifests else "nema compose ni manifesta",
    }


def update_cache(cache: Path, results: dict[str, dict]) -> None:
    data = {"projects": {}}
    if cache.exists():
        try:
            data = json.loads(cache.read_text())
        except json.JSONDecodeError:
            print(f"warning: corrupt cache {cache}, starting fresh", file=sys.stderr)
    data["generated"] = date.today().isoformat()
    data["projects"].update(results)
    data["projects"] = dict(sorted(data["projects"].items(), key=lambda kv: kv[0].lower()))
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("name", nargs="?")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--root", type=Path, default=ROOT)
    ap.add_argument("--cache", type=Path, default=CACHE)
    a = ap.parse_args(argv)
    if a.all == bool(a.name):
        ap.error("give a project name or --all")
    if a.all:
        targets = [d for d in sorted(a.root.iterdir()) if d.is_dir() and d.name != SELF and not d.name.startswith(".")]
    else:
        targets = [a.root / a.name]
        if not targets[0].is_dir():
            ap.error(f"not a directory: {targets[0]}")
    results = {d.name: collect(d) for d in targets}
    update_cache(a.cache, results)
    print(json.dumps(results, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
