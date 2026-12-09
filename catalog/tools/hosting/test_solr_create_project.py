import base64
import contextlib
import io
import json
import sys
import tempfile
import threading
import unittest
import zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import solr_create_project as scp

COLLS = ["shop_a", "shop_b"]
scp.CHECK_DELAY = 0


class PureTests(unittest.TestCase):
    def test_validate_name(self):
        scp.validate_name("shop_1")
        for bad in ("Shop", "a-b", ""):
            with self.assertRaises(ValueError):
                scp.validate_name(bad)

    def test_password(self):
        a, b = scp.generate_password(), scp.generate_password()
        self.assertEqual(len(a), 32)
        self.assertTrue(a.isalnum())
        self.assertNotEqual(a, b)

    def test_collection_names(self):
        self.assertEqual(scp.collection_names("shop"), COLLS)

    def _configset(self, files):
        d = Path(tempfile.mkdtemp()) / "conf"
        for name in files:
            p = d / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("x")
        return d

    def test_zip_root(self):
        d = self._configset(["solrconfig.xml", "managed-schema.xml", "lang/stop.txt"])
        names = zipfile.ZipFile(io.BytesIO(scp.zip_configset(d))).namelist()
        self.assertEqual(sorted(names), ["lang/stop.txt", "managed-schema.xml", "solrconfig.xml"])

    def test_zip_missing(self):
        d = self._configset(["solrconfig.xml"])
        with self.assertRaises(ValueError):
            scp.zip_configset(d)

    def test_no_args_help(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(scp.main([]), 0)
        self.assertIn("usage:", out.getvalue())
        self.assertIn("SOLR_ADMIN_USER", out.getvalue())

    def test_missing_configset(self):
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as cm:
                scp.main(["shop"])
        self.assertEqual(cm.exception.code, 2)

    def test_permissions(self):
        perms = scp.project_permissions("shop")
        self.assertEqual([p["name"] for p in perms],
                         ["shop-alias", "shop-collections", "shop-configs", "shop-data"])
        for p in perms:
            self.assertIn("admin", p["role"])
        by = {p["name"]: p for p in perms}
        self.assertEqual(by["shop-alias"]["params"], {
            "action": ["CREATEALIAS"], "name": ["shop"], "collections": ["REGEX:^shop_[ab]$"]})
        self.assertEqual(by["shop-collections"]["params"], {
            "action": ["RELOAD"], "name": ["REGEX:^shop_[ab]$"]})
        self.assertEqual(by["shop-configs"]["path"], "/admin/configs")
        self.assertEqual(by["shop-configs"]["params"], {"action": ["UPLOAD"], "name": ["REGEX:^shop_[ab]$"]})
        self.assertEqual(by["shop-data"]["collection"], COLLS)
        self.assertEqual(by["shop-data"]["path"], "/*")
        self.assertEqual(by["shop-data"]["role"], ["shop-search", "shop-admin", "admin"])
        for name in ("shop-alias", "shop-collections"):
            self.assertIsNone(by[name]["collection"])
            self.assertEqual(by[name]["path"], "/admin/collections")


class FakeServer:
    def __init__(self, status, body):
        seen = self.seen = {}

        class H(BaseHTTPRequestHandler):
            def do_GET(self):
                seen["auth"] = self.headers.get("Authorization")
                seen["path"] = self.path
                data = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *a):
                pass

        self.httpd = HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.httpd.server_port}"

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


class ClientTests(unittest.TestCase):
    def _call(self, status, body):
        srv = FakeServer(status, body)
        self.addCleanup(srv.close)
        client = scp.SolrClient(srv.url, "root", "pw")
        return srv, client

    def test_error_in_200(self):
        _, c = self._call(200, {"error": {"msg": "boom"}})
        with self.assertRaises(scp.SolrError) as cm:
            c.request("GET", "admin/collections", {"action": "LIST"})
        self.assertIn("boom", str(cm.exception))

    def test_failure_in_200(self):
        _, c = self._call(200, {"failure": {"node": "bad"}})
        with self.assertRaises(scp.SolrError):
            c.request("GET", "admin/collections", {"action": "LIST"})

    def test_401(self):
        _, c = self._call(401, {})
        with self.assertRaises(scp.SolrError) as cm:
            c.request("GET", "admin/collections", {"action": "LIST"})
        self.assertIn("401", str(cm.exception))

    def test_basic_auth_header(self):
        srv, c = self._call(200, {"collections": []})
        c.request("GET", "admin/collections", {"action": "LIST"})
        self.assertEqual(srv.seen["auth"], "Basic " + base64.b64encode(b"root:pw").decode())
        self.assertIn("wt=json", srv.seen["path"])

    def test_status_no_raise(self):
        _, c = self._call(403, {})
        self.assertEqual(c.status("admin/collections", {"action": "LIST"}, ("u", "p")), 403)


class FakeClient:
    def __init__(self, fail_op=None, aliases=None, collections=None, users=None, status_map=None,
                 fail_exc=None, flaky=0):
        self.calls = []
        self.fail_op = fail_op
        self.fail_exc = fail_exc
        self.flaky = flaky
        self.aliases = aliases or {}
        self.collections = collections or []
        self.users = users or {}
        self.perms = [{"name": "security-edit", "role": "admin", "index": 1},
                      {"name": "all", "role": "admin", "index": 2}]
        self.status_map = status_map or {}

    def _reindex(self):
        for i, p in enumerate(self.perms, 1):
            p["index"] = i

    def request(self, method, path, params=None, body=None, content_type=None, auth=None):
        params = params or {}
        op = params.get("action")
        if path in ("admin/authentication", "admin/authorization") and body:
            payload = json.loads(body)
            op = next(iter(payload))
        elif path in ("admin/authentication", "admin/authorization"):
            op = "GET " + path
        self.calls.append(op)
        if op == self.fail_op:
            raise (self.fail_exc or scp.SolrError(f"{op} failed"))
        if op == "LISTALIASES":
            return {"aliases": self.aliases}
        if op == "LIST":
            return {"collections": self.collections}
        if op == "GET admin/authentication":
            return {"authentication": {"credentials": self.users}}
        if op == "GET admin/authorization":
            return {"authorization": {"permissions": [dict(p) for p in self.perms]}}
        if op == "set-permission":
            p = dict(payload["set-permission"])
            before = p.pop("before")
            self.perms.insert(before - 1, p)
            self._reindex()
        if op == "update-permission":
            p = dict(payload["update-permission"])
            idx = p.pop("index")
            self.perms[idx - 1] = p
            self._reindex()
        if op == "delete-permission":
            idx = payload["delete-permission"]
            self.perms = [p for p in self.perms if p["index"] != idx]
            self._reindex()
        return {}

    def status(self, path, params, auth):
        self.calls.append(("status", path, params.get("action"), auth[0]))
        if self.flaky:
            self.flaky -= 1
            return 401
        return self.status_map.get((path, auth[0]), {
            ("shop/select", "shop-search"): 200,
            ("admin/collections", "shop-search"): 403,
            ("admin/collections", "shop-admin"): 200,
        }.get((path, auth[0]), 500))


class CreateProjectTests(unittest.TestCase):
    def test_happy_path(self):
        c = FakeClient()
        r = scp.create_project(c, "shop", b"zip")
        ops = [x for x in c.calls if isinstance(x, str)]
        self.assertEqual(ops, ["LISTALIASES", "LIST", "GET admin/authentication", "GET admin/authorization",
                               "UPLOAD", "CREATE", "UPLOAD", "CREATE", "set-user", "set-user-role",
                               "set-permission", "set-permission", "set-permission", "set-permission",
                               "GET admin/authorization", "set-permission", "CREATEALIAS"])
        self.assertEqual([p["name"] for p in c.perms][:5],
                         ["projects-read", "shop-alias", "shop-collections", "shop-configs", "shop-data"])
        self.assertEqual(c.perms[0]["role"], ["shop-admin", "admin"])
        self.assertEqual(r["alias"], "shop")
        self.assertEqual(r["collections"], COLLS)
        self.assertEqual(r["search_user"], "shop-search")
        self.assertEqual(r["admin_user"], "shop-admin")
        self.assertEqual(len(r["search_password"]), 32)
        self.assertEqual(len(r["admin_password"]), 32)

    def test_existing_alias(self):
        c = FakeClient(aliases={"shop": "shop_a"})
        with self.assertRaises(scp.SolrError):
            scp.create_project(c, "shop", b"zip")
        self.assertNotIn("UPLOAD", c.calls)

    def test_existing_collection(self):
        c = FakeClient(collections=["shop_b"])
        with self.assertRaises(scp.SolrError):
            scp.create_project(c, "shop", b"zip")
        self.assertNotIn("UPLOAD", c.calls)

    def test_existing_user(self):
        c = FakeClient(users={"shop-admin": "h s"})
        with self.assertRaises(scp.SolrError):
            scp.create_project(c, "shop", b"zip")
        self.assertNotIn("UPLOAD", c.calls)

    def test_rollback_on_alias_fail(self):
        c = FakeClient(fail_op="CREATEALIAS")
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(scp.SolrError):
                scp.create_project(c, "shop", b"zip")
        after = c.calls[c.calls.index("CREATEALIAS") + 1:]
        after = [x for x in after if x != "GET admin/authorization"]
        self.assertEqual(after, ["delete-permission"] * 5 + ["set-user-role", "delete-user"] + ["DELETE"] * 4)
        self.assertEqual([p["name"] for p in c.perms], ["security-edit", "all"])

    def test_verify_fail_rolls_back(self):
        c = FakeClient(status_map={("admin/collections", "shop-search"): 200})
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(scp.SolrError):
                scp.create_project(c, "shop", b"zip")
        self.assertIn("DELETEALIAS", c.calls)
        self.assertEqual(c.calls[-1], "DELETE")


class ReviewFixTests(unittest.TestCase):
    def test_create_failure_deletes_collection(self):
        c = FakeClient(fail_op="CREATE")
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(scp.SolrError):
                scp.create_project(c, "shop", b"zip")
        self.assertEqual(c.calls[c.calls.index("CREATE") + 1:], ["DELETE", "DELETE"])

    def test_second_create_failure_deletes_both(self):
        c = FakeClient()
        orig = c.request
        seen = []

        def request(method, path, params=None, **kw):
            if (params or {}).get("action") == "CREATE":
                seen.append(params["name"])
                if params["name"] == "shop_b":
                    c.calls.append("CREATE")
                    raise scp.SolrError("CREATE failed")
            return orig(method, path, params, **kw)

        c.request = request
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(scp.SolrError):
                scp.create_project(c, "shop", b"zip")
        self.assertEqual(seen, COLLS)
        self.assertEqual(c.calls[-4:], ["DELETE"] * 4)

    def test_check_retries_until_reloaded(self):
        c = FakeClient(flaky=2)
        with mock.patch.object(scp.time, "sleep"):
            r = scp.create_project(c, "shop", b"zip")
        self.assertEqual(r["alias"], "shop")
        self.assertNotIn("DELETEALIAS", c.calls)

    def test_non_solr_error_rolls_back(self):
        c = FakeClient(fail_op="CREATEALIAS", fail_exc=TimeoutError("read timeout"))
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(TimeoutError):
                scp.create_project(c, "shop", b"zip")
        self.assertEqual(c.calls[-1], "DELETE")
        self.assertIn("delete-user", c.calls)


class SharedReadTests(unittest.TestCase):
    def _existing(self):
        c = FakeClient()
        c.perms.insert(0, scp.read_permission(["shop-admin", "admin"]))
        c._reindex()
        return c

    def test_second_project_extends_read_rule(self):
        c = self._existing()
        c.status_map = {("blog/select", "blog-search"): 200, ("admin/collections", "blog-search"): 403,
                        ("admin/collections", "blog-admin"): 200}
        scp.create_project(c, "blog", b"zip")
        read = [p for p in c.perms if p["name"] == "projects-read"]
        self.assertEqual(len(read), 1)
        self.assertEqual(read[0]["role"], ["shop-admin", "blog-admin", "admin"])
        self.assertIn("update-permission", c.calls)

    def test_rollback_restores_read_roles(self):
        c = self._existing()
        c.fail_op = "CREATEALIAS"
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(scp.SolrError):
                scp.create_project(c, "blog", b"zip")
        read = [p for p in c.perms if p["name"] == "projects-read"]
        self.assertEqual(read[0]["role"], ["shop-admin", "admin"])
        self.assertEqual([p["name"] for p in c.perms], ["projects-read", "security-edit", "all"])


class MainTests(unittest.TestCase):
    def _configset(self):
        d = Path(tempfile.mkdtemp())
        (d / "solrconfig.xml").write_text("x")
        (d / "managed-schema.xml").write_text("x")
        return d

    def test_main_prints_credentials(self):
        result = {"alias": "shop", "collections": COLLS, "search_user": "shop-search", "search_password": "S" * 32,
                  "admin_user": "shop-admin", "admin_password": "A" * 32}
        env = {"SOLR_ADMIN_USER": "root", "SOLR_ADMIN_PASSWORD": "pw"}
        out = io.StringIO()
        with mock.patch.dict("os.environ", env), mock.patch.object(scp, "create_project", return_value=result), \
                contextlib.redirect_stdout(out):
            code = scp.main(["shop", "--configset", str(self._configset()), "--url", "http://h:8983"])
        self.assertEqual(code, 0)
        text = out.getvalue()
        for s in ("shop-search", "S" * 32, "shop-admin", "A" * 32, "shop_a, shop_b", "http://h:8983"):
            self.assertIn(s, text)

    def test_main_missing_env(self):
        err = io.StringIO()
        with mock.patch.dict("os.environ", {}, clear=True), contextlib.redirect_stderr(err):
            code = scp.main(["shop", "--configset", str(self._configset()), "--url", "http://h:8983"])
        self.assertEqual(code, 1)
        self.assertIn("SOLR_ADMIN_USER", err.getvalue())


if __name__ == "__main__":
    unittest.main()
