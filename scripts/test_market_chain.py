import sqlite3
import unittest
import tempfile
from pathlib import Path
import market_chain as chain


class Chain(unittest.TestCase):
    def test_queue(self):
        row = dict(kit="a"*15, name="模型甲乙丙丁", brand="品牌", code="KP123", grade="", scale="", terms=[])
        self.assertEqual(chain.queue([row], [], {}, {}, 456)[0]["keyword"], "品牌 KP123")
        self.assertFalse(chain.queue([row], [row], {}, {}, 456))
        self.assertFalse(chain.due(456, 432, "周"))
        self.assertTrue(chain.due(456, 288, "周"))
        self.assertFalse(chain.due(456, 432, "月"))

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
            self.assertEqual(chain.publish(db,Path(folder),{k}),1)
            doc = chain.read(Path(folder)/("reference-"+k+".json"))
            self.assertEqual(doc["days"],[dict(hour=16,cents=10000,count=1,comparable=False)])
        db.close()


if __name__ == "__main__":
    unittest.main()
