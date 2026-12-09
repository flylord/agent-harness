import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import render as r


def proj(name, compose=(), dev=(), **kw):
    base = {"name": name, "git": {"last_commit": "2026-11-22"}, "has_project_docs": False,
            "compose": list(compose), "manifests": [], "dev_ports": list(dev), "urls": [],
            "errors": [], "skipped": None}
    base.update(kw)
    return base


def svc(service, host, container=80, image="img"):
    return {"file": "docker-compose.yml", "service": service, "image": image, "build": None,
            "ports": [{"host": host, "container": container, "raw": f"{host}:{container}"}]}


def dev(port, service="web (vite)"):
    return {"file": "web/vite.config.ts", "service": service, "port": port}


class RenderTests(unittest.TestCase):
    def cache(self, *projects):
        return {"generated": "2026-11-22", "projects": {p["name"]: p for p in projects}}

    def test_collision(self):
        out = r.render_ports(self.cache(proj("a", dev=[dev(5173)]), proj("b", dev=[dev(5173)])))
        rows = [l for l in out.splitlines() if l.startswith("| 5173")]
        self.assertEqual(len(rows), 2)
        self.assertTrue(all("**sudar**" in l for l in rows))

    def test_same_project_twice_is_not_collision(self):
        p = proj("a", dev=[dev(3030, "be (PORT)"), {"file": "be/.env.test", "service": "be (PORT)", "port": 3030}])
        self.assertNotIn("**sudar**", r.render_ports(self.cache(p)))

    def test_port_rows_sorted_and_kinds(self):
        rows = r.port_rows(self.cache(proj("a", compose=[svc("db", 3020)], dev=[dev(1025)])))
        self.assertEqual([(x["port"], x["kind"]) for x in rows], [(1025, "dev"), (3020, "docker")])

    def test_free_ranges(self):
        self.assertEqual(r.free_ranges({3000, 3005}, 3000, 3010), [(3001, 3004), (3006, 3010)])

    def test_unresolved_not_blocking(self):
        c = self.cache(proj("a", compose=[svc("db", None, 3306)]))
        out = r.render_ports(c)
        self.assertIn("Nerazrešeni", out)
        self.assertIn("3000 do 9999", out)
        self.assertEqual(r.port_rows(c), [])

    def test_apply_auto_block_keeps_manual(self):
        page = "# a\n<!-- auto:start -->\nstaro\n<!-- auto:end -->\n## Šta je urađeno\nmoj tekst\n"
        out = r.apply_auto_block(page, "novo")
        self.assertIn("novo", out)
        self.assertNotIn("staro", out)
        self.assertIn("moj tekst", out)

    def test_apply_auto_block_inserts_under_title(self):
        out = r.apply_auto_block("---\nlast_commit: x\n---\n# a\n## Posebno\n", "novo")
        self.assertLess(out.index("# a"), out.index("novo"))
        self.assertLess(out.index("novo"), out.index("## Posebno"))

    def test_auto_block_content(self):
        p = proj("a", compose=[svc("db", 3020, 3306, "mariadb:10.11")],
                 manifests=[{"file": "package.json", "kind": "npm", "name": "a", "deps": {"react": "^19.2.6"}}])
        out = r.render_auto_block(p)
        self.assertIn("mariadb:10.11", out)
        self.assertIn("http://localhost:3020", out)
        self.assertIn("react ^19.2.6", out)

    def test_index_summary_and_skipped(self):
        c = self.cache(proj("a"), proj("b", skipped="nema compose ni manifesta"))
        out = r.render_index(c, {"a": "Opis a."})
        self.assertIn("[[a]]", out)
        self.assertIn("Opis a.", out)
        self.assertIn("nema compose ni manifesta", out)

    def test_read_summary(self):
        page = "# a\n## Kratak pregled\n\nPrvi pasus\nnastavak.\n\nDrugi.\n## Dalje\n"
        self.assertEqual(r.read_summary(page), "Prvi pasus nastavak.")

    def test_no_dashes(self):
        c = self.cache(proj("a", compose=[svc("db", 3020)], dev=[dev(3020)]), proj("b", skipped="x"))
        for text in (r.render_ports(c), r.render_index(c, {}), r.render_auto_block(c["projects"]["a"])):
            self.assertNotRegex(text, "[\u2013\u2014]")


if __name__ == "__main__":
    unittest.main()
