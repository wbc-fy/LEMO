import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import tag_batch as batch
from tag_rules import classify, web_terms


def kit(name="Falcon Ranger", **overrides):
    row = dict(id="auto00000000001", brand="测试", name=name, title=name, productNo="AB-123",
               version="DX", sourceUrl="https://example.org/dx", productType="拼装", note={})
    row.update(overrides)
    row["key"] = batch.fingerprint(row)
    return row


class TestBatch(unittest.TestCase):
    def test_same_domain_and_variant(self):
        def hit(domain, title="猎鹰游侠 (Falcon Ranger) DX"):
            return dict(title=title, text="配有狙击步枪。盾牌另售。俗称「小鹰」。", url=f"https://{domain}/dx")

        first = hit("a.shop.com")
        for other in [hit("b.shop.com"), hit("two.net", "Falcon Ranger"), hit("two.net", "Falcon Ranger DX Limited")]:
            self.assertFalse(web_terms(kit(), [first, other]))
        terms = web_terms(kit(), [first, hit("two.net")])
        self.assertIn("小鹰", terms)
        self.assertIn("猎鹰游侠", terms)
        self.assertIn("狙击枪", terms)
        self.assertNotIn("盾牌", terms)

    def test_local_and_negative(self):
        groups, _ = classify(kit("Frame Arms Girl Ray Falx", intro="战术风。配备突击步枪。盾牌另售。"), [])
        self.assertIn("闪镰", groups["aliases"])
        self.assertIn("机娘", groups["styles"])
        self.assertIn("战术", groups["styles"])
        self.assertIn("突击步枪", groups["gear"])
        self.assertNotIn("盾牌", groups["gear"])
        self.assertFalse(classify(kit("普通样品"), [])[0]["gear"])

    def test_ledger_resume_and_publication(self):
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            db = batch.ledger(work / "calls.sqlite")
            try:
                target = work / "out.json"
                row = kit()
                changed = kit(version="普通版")
                with patch.object(batch, "search", return_value=[{"status": "ok", "hits": []}]) as search:
                    batch.enrich(db, [row], 1, 5)
                    batch.enrich(db, [row, changed], 1, 5)
                    self.assertEqual(search.call_count, 1)
                    self.assertEqual(batch.reserve(db, [row, changed], 2, 1), [changed])
                    self.assertFalse(batch.reserve(db, [changed], 2, 1))
                batch.materialize(db, [row], target, work)
                self.assertNotIn("hits", target.read_text("utf8"))
                self.assertEqual(json.loads(target.read_text("utf8"))["rows"][row["id"]]["version"], "DX")
                with self.assertRaises(ValueError):
                    batch.enrich(db, [row], 1001, 4)
                with self.assertRaises(ValueError):
                    batch.materialize(db, [], target, work)
            finally:
                db.close()

    def test_paid_cli_requires_current_approval(self):
        for flags in (["--cap", "950"],
                      ["--cap", "950", "--limit", "3", "--approved-calls", "2"],
                      ["--automatic", "--cap", "950", "--approved-calls", "10"]):
            with self.subTest(flags=flags), patch("sys.argv", ["tag_batch.py", *flags]), \
                 patch.object(batch, "search") as search, patch("sys.stderr"):
                with self.assertRaises(SystemExit):
                    batch.main()
                search.assert_not_called()

    def test_automatic_never_spends_remaining_budget(self):
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            target = work / "out.json"
            row = kit()
            db = batch.ledger(work / "tag-search.sqlite")
            with db:
                db.executemany("INSERT INTO calls VALUES (?,0,'ok','[]')", [(str(i),) for i in range(999)])
            db.close()
            target.write_text('{"version":"search-v1","rows":{}}', "utf8")
            with patch.object(batch, "OUTPUT", target), patch.object(batch, "WORK", work), \
                 patch.object(batch, "snapshot", return_value=[row]), patch("pressure.check"), patch.object(batch, "night_window", return_value=True), \
                 patch("sys.argv", ["tag_batch.py", "--automatic"]), \
                 patch.object(batch, "search", return_value=[{"status": "ok", "hits": []}]) as search, \
                 patch.object(batch, "materialize", side_effect=lambda db, rows, **kwargs: original(db, rows, target, work, **kwargs)):
                batch.main()
                batch.main()
                row["version"] = "新款"
                batch.main()
                search.assert_not_called()
                self.assertEqual(json.loads(target.read_text("utf8"))["rows"][row["id"]]["version"], "新款")

    def test_skip_automatic_tags_outside_window(self):
        with patch.object(batch, "night_window", return_value=False), patch.object(batch, "snapshot") as read, \
                patch("sys.argv", ["tag_batch.py", "--automatic"]):
            batch.main()
            read.assert_not_called()

    def test_auto_no_repeat(self):
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            target = work / "out.json"
            row = kit()
            with patch.object(batch, "OUTPUT", target), patch.object(batch, "WORK", work), \
                 patch.object(batch, "snapshot", return_value=[row]), patch("pressure.check"), patch.object(batch, "night_window", return_value=True), \
                 patch("sys.argv", ["tag_batch.py", "--automatic"]), patch.object(batch, "search") as search, \
                 patch.object(batch, "materialize", side_effect=lambda db, rows, **kwargs: original(db, rows, target, work, **kwargs)):
                batch.main()
                batch.main()
                search.assert_not_called()
                self.assertTrue(target.exists())


original = batch.materialize
