import json
import runpy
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
    def setUp(self):
        # 允许从仓库根目录或本目录启动，自动任务只读仓库词表和临时目录。
        lib = patch.object(batch, "LIB", Path(__file__).resolve().parents[3] / "src/lib")
        lib.start()
        self.addCleanup(lib.stop)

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
                 patch("sys.argv", ["tag_batch.py", "--automatic", "--live", str(work / "live.json")]), \
                 patch.object(batch, "search", return_value=[{"status": "ok", "hits": []}]) as search:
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

    def test_quote_projection(self):
        row = kit(grade=None, scale="1/100", intro="私有凭证", jan="0123456789012")
        aliases = ["https://example.org", "甲" * 33, "RX-78-2 元祖高达", "元祖", "第三条"]
        records = {row["id"]: {"aliases": aliases, "version": "不能用索引覆盖主档"}}
        projection = batch.quote_index([row], records)
        self.assertEqual(projection, [{
            "kit": row["id"], "name": "Falcon Ranger", "brand": "测试", "code": "AB-123",
            "grade": "", "scale": "1/100", "version": "DX", "productType": "拼装",
            "terms": ["RX-78-2 元祖高达", "元祖"],
        }])

        # 独立部署的采价进程必须能直接消费目录。别名和原始证据不能进入版本绑定。
        market = runpy.run_path(str(Path(__file__).resolve().parents[2] / "market_chain.py"))
        self.assertEqual(market["editions"](projection), {row["id"]: {
            "brand": "测试", "name": "Falcon Ranger", "productNo": "AB-123",
            "version": "DX", "grade": "", "scale": "1/100", "productType": "拼装",
        }})

    def test_invalid_catalog_never_overwrites(self):
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            target = work / "out.json"
            quote = work / "quote-index.json"
            target.write_text("原检索", "utf8")
            quote.write_text("原查价", "utf8")
            for rows in [[], [kit(), kit()], [kit(id="../bad")], [kit(id=None)], [{}]]:
                with self.subTest(rows=rows), self.assertRaises(ValueError):
                    batch.materialize(None, rows, target, work)
                self.assertEqual(target.read_text("utf8"), "原检索")
                self.assertEqual(quote.read_text("utf8"), "原查价")

    def test_automatic_repairs_projections_independently(self):
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            target = work / "out.json"
            quote = work / "quote-index.json"
            row = kit()
            original_key = row["key"]
            with patch.object(batch, "OUTPUT", target), patch.object(batch, "WORK", work), \
                 patch.object(batch, "snapshot", return_value=[row]), patch("pressure.check"), patch.object(batch, "night_window", return_value=True), \
                 patch("sys.argv", ["tag_batch.py", "--automatic", "--live", str(work / "live.json")]), \
                 patch.object(batch, "search") as search, patch.object(batch, "publish", wraps=batch.publish) as publish:
                batch.main()
                publish.reset_mock()
                batch.main()
                publish.assert_not_called()

                def repair(path):
                    publish.reset_mock()
                    batch.main()
                    self.assertEqual([call.args[0] for call in publish.call_args_list], [path])

                with patch.object(batch, "classify", side_effect=AssertionError("重建报价不应重算检索词")):
                    for field, value in [("grade", "MG"), ("scale", "1/100"), ("productType", "成品")]:
                        row[field] = value
                        repair(quote)
                        self.assertEqual(batch.load(quote)[0][field], value)
                    expected = batch.load(quote)
                    quote.unlink()
                    repair(quote)
                    quote.write_text("[", "utf8")
                    repair(quote)
                    quote.write_text(json.dumps([{**expected[0], "code": "错版"}]), "utf8")
                    repair(quote)
                    self.assertEqual(batch.load(quote), expected)

                row["intro"] = "配备狙击步枪。"
                repair(target)
                expected = batch.load(target)
                self.assertIn("狙击枪", expected["rows"][row["id"]]["gear"])
                self.assertEqual(row["key"], original_key)
                target.unlink()
                repair(target)
                target.write_text("{", "utf8")
                repair(target)
                stale = batch.load(target)
                stale["rows"][row["id"]]["aliases"] = ["错版"]
                target.write_text(json.dumps(stale), "utf8")
                repair(target)
                self.assertEqual(batch.load(target), expected)
                search.assert_not_called()
