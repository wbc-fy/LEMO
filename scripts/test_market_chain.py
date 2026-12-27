from contextlib import closing
from unittest.mock import patch
import sqlite3
import unittest
import tempfile
from pathlib import Path
import market_chain as chain


def quote_row(**changes):
    row = dict(kit="a"*15, name="模型甲乙丙丁", brand="品牌", code="KP123", grade="", scale="",
               terms=["检索别名"], version="2.0", productType="拼装")
    return {**row, **changes}


class Chain(unittest.TestCase):
    def test_invalid_inputs_stop_before_opening_ledger(self):
        row = quote_row()
        for index in ([], [row, row], [quote_row(kit="!!")], [quote_row(terms=["https://example.org"])],
                      [quote_row(code=None)], [quote_row(shop="私有")], [dict(kit=row["kit"])]):
            with self.subTest(index=index), tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                with self.assertRaises(ValueError):
                    chain.process(root, root, index, offline=True)
                self.assertFalse((root/"reference.sqlite3").exists())

    def test_version_required_for_discovery(self):
        item = chain.model(quote_row())
        def validate(title):
            return chain.validate(item, dict(keyword=item["keyword"],
                                  offers=[dict(title=title, platform="jd", price="100")]))
        self.assertFalse(validate("品牌 检索别名 2.0"))
        self.assertFalse(validate("品牌 模型甲乙丙丁 20.0"))
        self.assertTrue(validate("品牌 模型甲乙丙丁 2.0"))

    def test_offline_upgrade_rebuild_and_version_conflict(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(chain.dq, search=self.fail):
            root = Path(folder)
            path = root/"reference.sqlite3"
            first, second = quote_row(), quote_row(kit="b"*15, name="模型乙")
            chain.write(root/"plan.json", [chain.model(first)])
            # 沿用已有日线，公开投影可随时从私有库重建。
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("create table days(kit,hour,cents,n,primary key(kit,hour))")
                db.executemany("insert into days values(?,16,10000,1)", [(r["kit"],) for r in (first, second)])
            def rebuild(row):
                chain.process(root, root, [row, second], offline=True)
            original = root/("reference-"+first["kit"]+".json")
            other = root/("reference-"+second["kit"]+".json")
            rebuild(first)
            expected = chain.read(original)
            self.assertEqual(set(expected), {"kit", "edition", "days"})
            self.assertEqual(expected["edition"]["productNo"], first["code"])
            self.assertNotIn("检索别名", original.read_text("utf8"))
            original.write_text("{", "utf8")
            rebuild(quote_row(terms=["新词"]))
            self.assertEqual(chain.read(original), expected)
            original.unlink()
            other.unlink()
            rebuild(quote_row(version="豪华版"))
            self.assertFalse(original.exists())
            self.assertTrue(other.exists())
            with closing(sqlite3.connect(path)) as db:
                self.assertEqual(db.execute("select count(*) from days").fetchone()[0], 2)
            rebuild(first)
            self.assertEqual(chain.read(original), expected)

    def test_queue(self):
        row = dict(kit="a"*15, name="模型甲乙丙丁", brand="品牌", code="KP123", grade="", scale="", terms=[])
        self.assertEqual(chain.queue([row], [], {}, {}, 456)[0]["keyword"], "品牌 KP123")
        self.assertFalse(chain.queue([row], [row], {}, {}, 456))
        self.assertFalse(chain.due(456, 432, "周"))
        self.assertTrue(chain.due(456, 288, "周"))
        self.assertFalse(chain.due(456, 432, "月"))

    def test_replay_does_not_relabel_another_edition(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            old = chain.model(quote_row(version="2.0"))
            old.pop("version")  # 旧计划只在匹配词内携带版本。
            sample = dict(at=16*3600, keyword=old["keyword"],
                          offers=[dict(platform="jd", title="品牌 模型甲乙丙丁 2.0", price="100")])
            chain.write(root/"plan.json", [old])
            chain.write(root/"samples-16.json", {old["kit"]: sample})
            path = root/("reference-"+old["kit"]+".json")
            chain.process(root, root, [quote_row(version="3.0")], offline=True)
            self.assertFalse(path.exists())
            chain.process(root, root, [quote_row(version="2.0")], offline=True)
            self.assertEqual(chain.read(path)["days"][0]["cents"], 10000)

    def test_empty_ledger_allows_spec_correction(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            first = quote_row()
            chain.write(root/"plan.json", [chain.model(first)])
            chain.process(root, root, [first], offline=True)
            newer = quote_row(grade="MG", scale="1/100")
            chain.process(root, root, [newer], offline=True)
            with closing(sqlite3.connect(root/"reference.sqlite3")) as db:
                self.assertEqual(chain.bind_editions(db, chain.editions([newer])), chain.editions([newer]))
                db.execute("insert into review values(?,16,10000,'待核')", (first["kit"],))
                self.assertEqual(chain.bind_editions(db, chain.editions([first])), {})

    def test_filter_and_publish(self):
        k = "a"*15
        m = dict(kit=k,name="模型甲",keyword="查甲",require=["品牌","模型甲"],low=10,high=500)
        db = sqlite3.connect(":memory:")
        db.executescript("create table days(kit,hour,cents,n,primary key(kit,hour));"
                         "create table review(kit,hour,cents,reason,primary key(kit,hour));")
        def submit(hour, title, price):
            offer = dict(title=title,platform="jd",price=price)
            chain.ingest(db,hour,[m],{k:dict(keyword="查甲",offers=[offer])})
        submit(16,"品牌模型甲成品脸","50")
        submit(16,"品牌模型甲预售","60")
        submit(16,"品牌模型甲","100")
        submit(16,"品牌模型甲","100")
        submit(40,"品牌模型甲","115")
        self.assertEqual(db.execute("select count(*) from review").fetchone()[0],1)
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(chain.publish(db,Path(folder),chain.editions([quote_row()])),1)
            doc = chain.read(Path(folder)/("reference-"+k+".json"))
            self.assertEqual(doc["days"],[dict(hour=16,cents=10000,count=1,comparable=False)])
        db.close()


if __name__ == "__main__":
    unittest.main()
