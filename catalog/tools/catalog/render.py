#!/usr/bin/env python3
"""Render portovi.md, !index.md and page auto blocks from the catalog cache."""
import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

from collect import CACHE

OUT = CACHE.parent.parent
START, END = "<!-- auto:start -->", "<!-- auto:end -->"
LO, HI = 3000, 9999


def _all_ports(cache: dict):
    for name, p in cache["projects"].items():
        for s in p.get("compose", []):
            for port in s["ports"]:
                yield {"port": port["host"], "project": name, "service": f"{s['service']} ({s['image'] or 'build'})",
                       "kind": "docker", "file": s["file"], "raw": port["raw"]}
        for d in p.get("dev_ports", []):
            yield {"port": d["port"], "project": name, "service": d["service"], "kind": "dev",
                   "file": d["file"], "raw": str(d["port"])}


def port_rows(cache: dict) -> list[dict]:
    return sorted((x for x in _all_ports(cache) if x["port"] is not None),
                  key=lambda x: (x["port"], x["project"], x["service"]))


def free_ranges(ports: set[int], lo: int = LO, hi: int = HI) -> list[tuple[int, int]]:
    out, start = [], None
    for n in range(lo, hi + 1):
        if n in ports:
            if start is not None:
                out.append((start, n - 1))
                start = None
        elif start is None:
            start = n
    if start is not None:
        out.append((start, hi))
    return out


def render_ports(cache: dict) -> str:
    rows = port_rows(cache)
    users = defaultdict(set)
    for x in rows:
        users[x["port"]].add(x["project"])
    lines = ["# Portovi", "", f"Generisano: {cache.get('generated', '')}. Izvor: `tools/catalog/collect.py`.", "",
             "| Port | Projekat | Servis | Vrsta | Izvor | Sudar |", "|---|---|---|---|---|---|"]
    for x in rows:
        flag = "**sudar**" if len(users[x["port"]]) > 1 else ""
        lines.append(f"| {x['port']} | [[{x['project']}]] | {x['service']} | {x['kind']} | `{x['file']}` | {flag} |")
    unresolved = [x for x in _all_ports(cache) if x["port"] is None]
    lines += ["", "## Nerazrešeni portovi", ""]
    lines += [f"- [[{x['project']}]] {x['service']}: `{x['raw']}` u `{x['file']}`" for x in unresolved] or ["Nema."]
    lines += ["", f"## Slobodni opsezi ({LO} do {HI})", ""]
    lines += [f"- {a}" if a == b else f"- {a} do {b}" for a, b in free_ranges(set(users))]
    return "\n".join(lines) + "\n"


def _stack(p: dict) -> str:
    deps = []
    for m in p.get("manifests", []):
        deps += [f"{k} {v}".strip() for k, v in m["deps"].items() if f"{k} {v}".strip() not in deps]
    images = sorted({s["image"] for s in p.get("compose", []) if s["image"]})
    return ", ".join(deps + images)


def render_index(cache: dict, summaries: dict[str, str]) -> str:
    active = {n: p for n, p in cache["projects"].items() if not p.get("skipped")}
    skipped = {n: p for n, p in cache["projects"].items() if p.get("skipped")}
    lines = ["# Katalog projekata", "", f"Generisano: {cache.get('generated', '')}. Portovi: [[portovi]].", "",
             "| Projekat | Putanja | Opis | Stack | .project_docs | Poslednji commit |", "|---|---|---|---|---|---|"]
    for n, p in active.items():
        commit = (p.get("git") or {}).get("last_commit") or "nema gita"
        docs = "da" if p.get("has_project_docs") else "ne"
        desc = summaries.get(n, "nije opisano").replace("|", "/")
        lines.append(f"| [[{n}]] | `{p['path']}` | {desc} | {_stack(p)} | {docs} | {commit} |")
    lines += ["", "## Nije obrađeno", ""]
    lines += [f"- {n}: {p['skipped']}" for n, p in skipped.items()] or ["Nema."]
    return "\n".join(lines) + "\n"


def render_auto_block(p: dict) -> str:
    lines = [f"**Putanja:** `{p['path']}`", "", f"**Stack:** {_stack(p) or 'nije nađeno'}", ""]
    if p.get("compose"):
        lines += ["| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |", "|---|---|---|---|---|"]
        for s in p["compose"]:
            ports = ", ".join(f"{x['host'] if x['host'] is not None else '?'}:{x['container']}" for x in s["ports"]) or "nema"
            local = ", ".join(f"http://localhost:{x['host']}" for x in s["ports"] if x["host"]) or "nema"
            lines.append(f"| {s['service']} | {s['image'] or 'build: ' + str(s['build'])} | {ports} | {local} | `{s['file']}` |")
        lines.append("")
    if p.get("dev_ports"):
        lines += ["| Dev servis | Port | Lokalno | Fajl |", "|---|---|---|---|"]
        lines += [f"| {d['service']} | {d['port']} | http://localhost:{d['port']} | `{d['file']}` |" for d in p["dev_ports"]]
        lines.append("")
    if p.get("errors"):
        lines += ["Greške pri čitanju:", *[f"- {e}" for e in p["errors"]], ""]
    return "\n".join(lines).rstrip() + "\n"


def apply_auto_block(page: str, block: str) -> str:
    wrapped = f"{START}\n{block.rstrip()}\n{END}"
    if START in page and END in page:
        return re.sub(re.escape(START) + r".*?" + re.escape(END), lambda _: wrapped, page, count=1, flags=re.S)
    m = re.search(r"^# .*$", page, flags=re.M)
    if not m:
        return wrapped + "\n" + page
    return page[:m.end()] + "\n" + wrapped + "\n" + page[m.end():]


def read_summary(page: str) -> str | None:
    m = re.search(r"^## Kratak pregled\s*\n(.*?)(?=^## |\Z)", page, flags=re.M | re.S)
    if not m:
        return None
    para = m.group(1).strip().split("\n\n")[0]
    return " ".join(para.split()) or None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--cache", type=Path, default=CACHE)
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args(argv)
    cache = json.loads(a.cache.read_text())
    summaries = {}
    for name, p in cache["projects"].items():
        page = a.out / f"{name}.md"
        if page.exists():
            text = apply_auto_block(page.read_text(), render_auto_block(p))
            page.write_text(text)
            if s := read_summary(text):
                summaries[name] = s
    (a.out / "portovi.md").write_text(render_ports(cache))
    (a.out / "!index.md").write_text(render_index(cache, summaries))
    return 0


if __name__ == "__main__":
    sys.exit(main())
