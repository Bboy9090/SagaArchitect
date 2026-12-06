"""Reconciled studio API (main 3-pane routes) under #187 integrity rules.

Synthetic records in isolated temporary directories only.
"""
import json
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import app_engine as engine

ROOT = pathlib.Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1:8765"
HERO = {"kind": "Character", "name": "Test Hero", "era": "Act I", "canon": "Draft", "body": "Original",
        "tags": "lead, act-1", "relations": "Test Guild"}
GUILD = {"kind": "Faction", "name": "Test Guild", "era": "Act I", "canon": "Locked", "body": ""}


class StudioAPITests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = pathlib.Path(temp.name)
        self.path = self.dir / "records.json"
        self.exports = self.dir / "exports"
        self.exports.mkdir()
        for name, value in (("_db", self.path), ("_export_dir", self.exports)):
            p = patch.object(engine, name, return_value=value)
            p.start()
            self.addCleanup(p.stop)
        meta = json.loads((ROOT / "app_meta.json").read_text())
        self.c = engine.create_app(8765, ROOT, meta).test_client()

    def req(self, method, url, **kw):
        return getattr(self.c, method)(url, base_url=BASE, **kw)

    def test_edit_continuity_export_flow(self):
        hero = self.req("post", "/api/bible", json=HERO).json["entry"]
        self.assertEqual(hero["tags"], ["lead", "act-1"])
        rep = self.req("get", "/api/continuity").json
        self.assertFalse(rep["clean"])
        self.assertEqual(rep["unresolved_relations"][0]["relation"], "Test Guild")
        self.req("post", "/api/bible", json=GUILD)
        self.assertTrue(self.req("get", "/api/continuity").json["clean"])
        r = self.req("put", f"/api/bible/{hero['id']}", json={"canon": "Locked", "body": "Edited <b>text</b>"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json["entry"]["body"], "Edited <b>text</b>")
        self.assertEqual(self.req("put", "/api/bible/meta", json={"universe": "Synthetic Saga"}).status_code, 200)
        md = self.req("post", "/api/export", json={"format": "md"}).json
        text = pathlib.Path(md["path"]).read_text()
        self.assertIn("# Synthetic Saga", text)
        self.assertIn("Edited <b>text</b>", text)
        js = self.req("post", "/api/export", json={"format": "json"}).json
        self.assertEqual(json.loads(pathlib.Path(js["path"]).read_text()), engine.load_bible())
        self.assertEqual(self.req("get", "/api/health").json["entries"], 2)

    def test_invalid_edits_rejected_and_store_unchanged(self):
        hero = self.req("post", "/api/bible", json=HERO).json["entry"]
        before = self.path.read_bytes()
        for body in ({"name": "  "}, {"kind": "Spaceship"}, {"canon": "Maybe"}, {}, {"tags": 5}, []):
            self.assertEqual(self.req("put", f"/api/bible/{hero['id']}", json=body).status_code, 400, body)
        self.assertEqual(self.req("put", "/api/bible/meta", json={"universe": ""}).status_code, 400)
        self.assertEqual(self.req("put", "/api/bible/nope", json={"name": "x"}).status_code, 404)
        self.assertEqual(self.req("delete", "/api/bible/nope").status_code, 404)
        self.assertEqual(self.req("post", "/api/export", json={"format": "exe"}).status_code, 400)
        self.assertEqual(self.req("put", f"/api/bible/{hero['id']}", data="x").status_code, 415)
        self.assertEqual(self.path.read_bytes(), before)

    def test_corrupt_store_blocks_every_mutation_and_export(self):
        self.path.write_bytes(b"{broken")
        for method, url, body in (("put", "/api/bible/e1", {"name": "x"}), ("delete", "/api/bible/e1", None),
                                  ("put", "/api/bible/meta", {"universe": "x"}), ("post", "/api/export", {"format": "md"}),
                                  ("get", "/api/continuity", None)):
            kw = {"json": body} if body is not None else {}
            self.assertEqual(self.req(method, url, **kw).status_code, 503, url)
        self.assertEqual(self.path.read_bytes(), b"{broken")
        self.assertEqual(list(self.exports.iterdir()), [])

    def test_stale_lock_blocks_edit_and_recovers_after_review(self):
        hero = self.req("post", "/api/bible", json=HERO).json["entry"]
        lock = self.path.with_name("records.json.write-lock")
        lock.touch()
        self.assertEqual(self.req("put", f"/api/bible/{hero['id']}", json={"body": "new"}).status_code, 503)
        self.assertEqual(engine.load_bible()["entries"][0]["body"], "Original")
        lock.unlink()  # operator-reviewed recovery
        self.assertEqual(self.req("put", f"/api/bible/{hero['id']}", json={"body": "new"}).status_code, 200)

    def test_main_schema_record_with_extra_fields_preserved_on_edit(self):
        legacy = {"universe": "Old", "summary": "kept", "entries": [
            {"id": "e1700000000000", "kind": "Location", "name": "Old Place", "era": "", "canon": "Draft", "body": "b",
             "tags": ["x"], "relations": [], "updated_at": "2026-01-01 00:00 UTC", "custom": {"keep": True}}]}
        self.path.write_text(json.dumps(legacy))
        r = self.req("put", "/api/bible/e1700000000000", json={"body": "edited"})
        self.assertEqual(r.status_code, 200)
        row = engine.load_bible()["entries"][0]
        self.assertEqual(row["custom"], {"keep": True})
        self.assertEqual(row["tags"], ["x"])
        self.assertEqual(engine.load_bible()["summary"], "kept")

    def test_delete_removes_only_target(self):
        a = self.req("post", "/api/bible", json=HERO).json["entry"]
        b = self.req("post", "/api/bible", json=GUILD).json["entry"]
        r = self.req("delete", f"/api/bible/{a['id']}")
        self.assertEqual(r.json["deleted"], a["id"])
        self.assertEqual([e["id"] for e in engine.load_bible()["entries"]], [b["id"]])

    def test_unknown_api_and_cross_origin_mutation(self):
        self.assertEqual(self.req("get", "/api/nope").status_code, 404)
        self.assertEqual(self.req("delete", "/api/bible/x", headers={"Origin": "https://evil.invalid"}).status_code, 403)


if __name__ == "__main__":
    unittest.main()
