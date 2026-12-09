#!/usr/bin/env python3
"""Create a SolrCloud project: two collections <project>_a and <project>_b, alias, search and admin users."""

import argparse
import base64
import io
import json
import os
import re
import secrets
import string
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

NAME_RE = re.compile(r"^[a-z0-9_]+$")
REQUIRED_FILES = ("solrconfig.xml", "managed-schema.xml")
CHECK_ATTEMPTS = 10
CHECK_DELAY = 1.0
READ_PERMISSION = "projects-read"
SLOTS = ("a", "b")

EPILOG = """environment:
  SOLR_ADMIN_USER      main Solr admin user (role admin)
  SOLR_ADMIN_PASSWORD  main Solr admin password

example:
  SOLR_ADMIN_USER=root SOLR_ADMIN_PASSWORD=... \\
    tools/hosting/solr_create_project.py shop --configset ../shop/solr/configset --url http://solr.local:8983
"""


class SolrError(Exception):
    pass


def validate_name(name: str) -> None:
    if not NAME_RE.match(name):
        raise ValueError(f"invalid project name {name!r}, allowed: {NAME_RE.pattern}")


def generate_password() -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(32))


def collection_names(project: str) -> list[str]:
    return [f"{project}_{slot}" for slot in SLOTS]


def zip_configset(path: Path) -> bytes:
    path = Path(path)
    missing = [f for f in REQUIRED_FILES if not (path / f).is_file()]
    if missing:
        raise ValueError(f"configset {path} is missing: {', '.join(missing)}")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in sorted(path.rglob("*")):
            if f.is_file():
                zf.write(f, f.relative_to(path).as_posix())
    return buf.getvalue()


def project_permissions(project: str) -> list[dict]:
    coll_re = f"REGEX:^{project}_[{''.join(SLOTS)}]$"
    admin_roles = [f"{project}-admin", "admin"]
    return [
        {"name": f"{project}-alias", "collection": None, "path": "/admin/collections",
         "params": {"action": ["CREATEALIAS"], "name": [project], "collections": [coll_re]},
         "role": admin_roles},
        {"name": f"{project}-collections", "collection": None, "path": "/admin/collections",
         "params": {"action": ["RELOAD"], "name": [coll_re]},
         "role": admin_roles},
        {"name": f"{project}-configs", "collection": None, "path": "/admin/configs",
         "params": {"action": ["UPLOAD"], "name": [coll_re]},
         "role": admin_roles},
        {"name": f"{project}-data", "collection": collection_names(project), "path": "/*",
         "role": [f"{project}-search", f"{project}-admin", "admin"]},
    ]


class SolrClient:
    def __init__(self, base_url: str, user: str, password: str):
        self.base_url = base_url.rstrip("/")
        self.auth = (user, password)

    def _open(self, method, path, params, body, content_type, auth):
        query = urllib.parse.urlencode({**(params or {}), "wt": "json"})
        req = urllib.request.Request(f"{self.base_url}/solr/{path}?{query}", data=body, method=method)
        user, password = auth or self.auth
        token = base64.b64encode(f"{user}:{password}".encode()).decode()
        req.add_header("Authorization", f"Basic {token}")
        if content_type:
            req.add_header("Content-Type", content_type)
        return urllib.request.urlopen(req, timeout=60)

    def request(self, method: str, path: str, params: dict | None = None, body: bytes | None = None,
                content_type: str | None = None, auth: tuple[str, str] | None = None) -> dict:
        label = f"{method} {path} {(params or {}).get('action', '')}".strip()
        try:
            with self._open(method, path, params, body, content_type, auth) as resp:
                raw = resp.read()
        except urllib.error.HTTPError as e:
            raise SolrError(f"{label}: HTTP {e.code}: {e.read().decode(errors='replace')[:500]}") from None
        except urllib.error.URLError as e:
            raise SolrError(f"{label}: {e.reason}") from None
        except OSError as e:
            raise SolrError(f"{label}: {e}") from None
        try:
            data = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            raise SolrError(f"{label}: response is not JSON") from None
        for key in ("error", "failure"):
            if data.get(key):
                raise SolrError(f"{label}: {key}: {json.dumps(data[key])[:500]}")
        return data

    def status(self, path: str, params: dict, auth: tuple[str, str]) -> int:
        try:
            with self._open("GET", path, params, None, None, auth) as resp:
                return resp.status
        except urllib.error.HTTPError as e:
            e.close()
            return e.code
        except urllib.error.URLError as e:
            raise SolrError(f"GET {path}: {e.reason}") from None


def _post_json(client, path, payload):
    return client.request("POST", path, body=json.dumps(payload).encode(), content_type="application/json")


def _check_free(client, project, users, perm_names):
    aliases = client.request("GET", "admin/collections", {"action": "LISTALIASES"}).get("aliases", {})
    if project in aliases:
        raise SolrError(f"alias {project!r} already exists")
    names = {project, *collection_names(project)}
    taken = [c for c in client.request("GET", "admin/collections", {"action": "LIST"}).get("collections", [])
             if c in names]
    if taken:
        raise SolrError(f"collections already exist: {', '.join(taken)}")
    creds = client.request("GET", "admin/authentication").get("authentication", {}).get("credentials", {})
    existing = [u for u in users if u in creds]
    if existing:
        raise SolrError(f"users already exist: {', '.join(existing)}")
    perms = client.request("GET", "admin/authorization").get("authorization", {}).get("permissions", [])
    clash = [p["name"] for p in perms if p.get("name") in perm_names]
    if clash:
        raise SolrError(f"permissions already exist: {', '.join(clash)}")


def read_permission(roles: list[str]) -> dict:
    return {"name": READ_PERMISSION, "collection": None, "path": "/admin/collections",
            "params": {"action": ["LIST", "LISTALIASES"]}, "role": roles}


def _grant_read(client, role):
    perms = client.request("GET", "admin/authorization").get("authorization", {}).get("permissions", [])
    current = next((p for p in perms if p.get("name") == READ_PERMISSION), None)
    if current is None:
        _post_json(client, "admin/authorization", {"set-permission": {**read_permission([role, "admin"]), "before": 1}})
        return lambda: _delete_permissions(client, {READ_PERMISSION})
    old_roles = current["role"] if isinstance(current["role"], list) else [current["role"]]
    roles = [r for r in old_roles if r != "admin"] + [role, "admin"]
    _post_json(client, "admin/authorization",
               {"update-permission": {**read_permission(roles), "index": current["index"]}})
    return lambda: _set_read_roles(client, old_roles)


def _set_read_roles(client, roles):
    perms = client.request("GET", "admin/authorization").get("authorization", {}).get("permissions", [])
    current = next(p for p in perms if p.get("name") == READ_PERMISSION)
    _post_json(client, "admin/authorization",
               {"update-permission": {**read_permission(roles), "index": current["index"]}})


def _delete_permissions(client, names):
    perms = client.request("GET", "admin/authorization").get("authorization", {}).get("permissions", [])
    indexes = sorted((p["index"] for p in perms if p.get("name") in names), reverse=True)
    for idx in indexes:
        _post_json(client, "admin/authorization", {"delete-permission": idx})


def create_project(client: SolrClient, project: str, configset: bytes) -> dict:
    validate_name(project)
    colls = collection_names(project)
    search_user, admin_user = f"{project}-search", f"{project}-admin"
    perms = project_permissions(project)
    perm_names = {p["name"] for p in perms}
    _check_free(client, project, (search_user, admin_user), perm_names)

    search_pw, admin_pw = generate_password(), generate_password()
    undo = []
    try:
        for coll in colls:
            client.request("POST", "admin/configs", {"action": "UPLOAD", "name": coll},
                           body=configset, content_type="application/octet-stream")
            undo.append(lambda c=coll: client.request("GET", "admin/configs", {"action": "DELETE", "name": c}))

            undo.append(lambda c=coll: client.request("GET", "admin/collections", {"action": "DELETE", "name": c}))
            client.request("GET", "admin/collections", {"action": "CREATE", "name": coll, "numShards": 1,
                                                        "replicationFactor": 1, "collection.configName": coll})

        _post_json(client, "admin/authentication", {"set-user": {search_user: search_pw, admin_user: admin_pw}})
        undo.append(lambda: _post_json(client, "admin/authentication", {"delete-user": [search_user, admin_user]}))

        _post_json(client, "admin/authorization",
                   {"set-user-role": {search_user: [search_user], admin_user: [admin_user]}})
        undo.append(lambda: _post_json(client, "admin/authorization",
                                       {"set-user-role": {search_user: None, admin_user: None}}))

        undo.append(lambda: _delete_permissions(client, perm_names))
        for perm in reversed(perms):
            _post_json(client, "admin/authorization", {"set-permission": {**perm, "before": 1}})
        undo.append(_grant_read(client, admin_user))

        client.request("GET", "admin/collections", {"action": "CREATEALIAS", "name": project, "collections": colls[0]})
        undo.append(lambda: client.request("GET", "admin/collections", {"action": "DELETEALIAS", "name": project}))

        checks = [
            (f"{project}/select", {"q": "*:*", "rows": 0}, (search_user, search_pw), 200),
            ("admin/collections", {"action": "LIST"}, (search_user, search_pw), 403),
            ("admin/collections", {"action": "LIST"}, (admin_user, admin_pw), 200),
        ]
        for path, params, auth, expected in checks:
            for attempt in range(CHECK_ATTEMPTS):
                got = client.status(path, params, auth)
                if got == expected:
                    break
                time.sleep(CHECK_DELAY)
            if got != expected:
                raise SolrError(f"check {auth[0]} on {path}: expected HTTP {expected}, got {got}")
    except BaseException:
        for action in reversed(undo):
            try:
                action()
            except SolrError as e:
                print(f"rollback step failed: {e}", file=sys.stderr)
        raise

    return {"alias": project, "collections": colls,
            "search_user": search_user, "search_password": search_pw,
            "admin_user": admin_user, "admin_password": admin_pw}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Create collections <project>_a and <project>_b, alias <project> and the "
                    "<project>-search / <project>-admin users on a SolrCloud server "
                    "(see project_docs/solr/03-bezbednost.md).",
        epilog=EPILOG, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("project", help="project name, also the alias name ([a-z0-9_]+)")
    parser.add_argument("--configset", required=True, type=Path,
                        help="directory with solrconfig.xml and managed-schema.xml")
    parser.add_argument("--url", required=True, help="Solr base URL, e.g. http://host:8983")
    return parser


def parse_args(argv: list[str]) -> argparse.Namespace:
    return build_parser().parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if not argv:
        build_parser().print_help()
        return 0
    args = parse_args(argv)
    user, password = os.environ.get("SOLR_ADMIN_USER"), os.environ.get("SOLR_ADMIN_PASSWORD")
    if not user or not password:
        print("error: SOLR_ADMIN_USER and SOLR_ADMIN_PASSWORD must be set", file=sys.stderr)
        return 1
    try:
        validate_name(args.project)
        configset = zip_configset(args.configset)
        result = create_project(SolrClient(args.url, user, password), args.project, configset)
    except (ValueError, SolrError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    print(f"url:        {args.url.rstrip('/')}/solr/{result['alias']}")
    print(f"alias:      {result['alias']}")
    print(f"collections: {', '.join(result['collections'])}")
    print(f"search:     {result['search_user']} / {result['search_password']}")
    print(f"admin:      {result['admin_user']} / {result['admin_password']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
