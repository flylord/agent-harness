import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import collect as c


def make(root: Path, files: dict[str, str]) -> Path:
    for rel, text in files.items():
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
    return root


class TmpCase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()


class ComposeEnvTests(TmpCase):
    def test_interpolate_default(self):
        self.assertEqual(c.interpolate("${P:-8080}", {}), "8080")
        self.assertIsNone(c.interpolate("${P}", {}))
        self.assertEqual(c.interpolate("${P}", {"P": "3020"}), "3020")
        self.assertEqual(c.interpolate("$P:80", {"P": "81"}), "81:80")

    def test_env_override(self):
        make(self.root, {".env.example": "A=1\nB=2\n", ".env": "# x\nB=3\n"})
        self.assertEqual(c.load_env(self.root), {"A": "1", "B": "3"})

    def test_is_secret(self):
        for k in ("DB_PASS", "TELEGRAM_BOT_TOKEN", "API_KEY", "DB_PASSWORD", "JWT_SECRET"):
            self.assertTrue(c.is_secret(k), k)
        self.assertFalse(c.is_secret("DB_PORT"))

    def test_parse_ports(self):
        self.assertEqual(c.parse_ports("127.0.0.1:3020:3306", {}),
                         [{"host": 3020, "container": 3306, "raw": "127.0.0.1:3020:3306"}])
        r = c.parse_ports("3020-3021:3306-3307", {})
        self.assertEqual([(x["host"], x["container"]) for x in r], [(3020, 3306), (3021, 3307)])
        self.assertEqual(c.parse_ports("8983", {})[0]["host"], None)
        self.assertEqual(c.parse_ports("8983", {})[0]["container"], 8983)
        r = c.parse_ports({"published": 80, "target": 8080}, {})
        self.assertEqual((r[0]["host"], r[0]["container"]), (80, 8080))
        r = c.parse_ports("${X}:80", {})
        self.assertEqual((r[0]["host"], r[0]["container"]), (None, 80))
        self.assertEqual(c.parse_ports("8080:80/udp", {})[0]["host"], 8080)

    def test_parse_ports_default_in_host(self):
        self.assertEqual(c.parse_ports("${PORT:-8080}:80", {})[0]["host"], 8080)
        r = c.parse_ports("127.0.0.1:${P:-81}:80", {})[0]
        self.assertEqual((r["host"], r["container"]), (81, 80))
        self.assertEqual(c.parse_ports("${PORT:-8080}:80", {"PORT": "9000"})[0]["host"], 9000)

    def test_scan_compose_project_manager_shape(self):
        make(self.root, {
            "Dockers/docker-compose.yml": "services:\n  db:\n    image: mariadb:10.11\n    ports:\n      - \"${DB_PORT}:3306\"\n",
            "Dockers/.env.example": "DB_PORT=3020\n",
        })
        services, errors = c.scan_compose(self.root)
        self.assertEqual(errors, [])
        self.assertEqual(len(services), 1)
        s = services[0]
        self.assertEqual((s["service"], s["image"], s["file"]), ("db", "mariadb:10.11", "Dockers/docker-compose.yml"))
        self.assertEqual(s["ports"][0]["host"], 3020)

    def test_bad_yaml(self):
        make(self.root, {"docker-compose.yml": "services: [\n  bad"})
        services, errors = c.scan_compose(self.root)
        self.assertEqual(services, [])
        self.assertEqual(len(errors), 1)
        self.assertIn("docker-compose.yml", errors[0])


class ManifestTests(TmpCase):
    def test_manifest_versions(self):
        make(self.root, {"app/package.json": json.dumps(
            {"name": "x", "dependencies": {"@nestjs/core": "^11.0.1", "lodash": "4"}})})
        m = c.scan_manifests(self.root)
        self.assertEqual(m[0]["deps"], {"@nestjs/core": "^11.0.1"})
        self.assertEqual((m[0]["kind"], m[0]["file"]), ("npm", "app/package.json"))

    def test_dev_ports(self):
        make(self.root, {
            "app/.env": "PORT=3030\n",
            "web/package.json": json.dumps({"scripts": {"dev": "vite --port 5173"}}),
        })
        ports = sorted(p["port"] for p in c.scan_dev_ports(self.root))
        self.assertEqual(ports, [3030, 5173])

    def test_dev_ports_skip_compose_keys(self):
        make(self.root, {
            "Dockers/docker-compose.yml": "services:\n  db:\n    image: m\n    ports: [\"${DB_PORT}:3306\"]\n",
            "Dockers/.env.example": "DB_PORT=3020\n",
        })
        self.assertEqual(c.scan_dev_ports(self.root), [])

    def test_vite_config_port(self):
        make(self.root, {"web/vite.config.ts": "export default {\n  server: {\n    port: 5173,\n  }\n}\n"})
        self.assertEqual([p["port"] for p in c.scan_dev_ports(self.root)], [5173])

    def test_urls_filter(self):
        make(self.root, {"scripts/deploy.sh": "HOST=pm.mybench.net\ncurl https://github.com/x\nhttp://localhost:3000\n"})
        urls = c.scan_urls(self.root)
        self.assertEqual(urls, [{"url": "pm.mybench.net", "file": "scripts/deploy.sh"}])

    def test_skipped(self):
        make(self.root, {"notes.md": "# hi\n"})
        self.assertIsNotNone(c.collect(self.root)["skipped"])

    def test_secret_never_emitted(self):
        make(self.root, {
            ".env": "DB_PASSWORD=hunter2\nPORT=3000\n",
            "docker-compose.yml": "services:\n  a:\n    image: x\n    environment:\n      P: ${DB_PASSWORD}\n",
        })
        self.assertNotIn("hunter2", json.dumps(c.collect(self.root)))

    def test_skips_node_modules(self):
        make(self.root, {"node_modules/x/package.json": json.dumps({"dependencies": {"react": "1"}})})
        self.assertEqual(c.scan_manifests(self.root), [])


class CliTests(TmpCase):
    def test_cache_merge(self):
        cache = self.root / ".data/projects.json"
        c.update_cache(cache, {"a": {"name": "a", "v": 1}, "b": {"name": "b"}})
        c.update_cache(cache, {"a": {"name": "a", "v": 2}})
        data = json.loads(cache.read_text())
        self.assertEqual(data["projects"]["a"]["v"], 2)
        self.assertIn("b", data["projects"])

    def test_corrupt_cache_starts_fresh(self):
        cache = self.root / "cache.json"
        cache.write_text("{broken")
        c.update_cache(cache, {"a": {"name": "a"}})
        self.assertEqual(list(json.loads(cache.read_text())["projects"]), ["a"])

    def test_all_skips_self(self):
        make(self.root, {"agent-harness/x.md": "", "x/package.json": "{}"})
        cache = self.root / "cache.json"
        c.main(["--all", "--root", str(self.root), "--cache", str(cache)])
        self.assertEqual(list(json.loads(cache.read_text())["projects"]), ["x"])


if __name__ == "__main__":
    unittest.main()
