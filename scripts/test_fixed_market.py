"""离线验证固定规格、回补与快照。"""
import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import daily_quotes as dq
import fixed_market as fm


class MarketTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.kit = "a"*15
        self.plan = [dict(kit=self.kit, name="B006 蚂蚁", keyword="蚂蚁",
                          require=["B006", "蚂蚁"], low=50, high=300)]
        self.sources = [dict(kit=self.kit, shop=str(i), item=str(i), sku="B006",
                             url=f"https://store{i}.example.org/item/{i}", seller="店"+str(i),
                             mode="page") for i in range(4)]
        dq.write(self.root/"fixed.json", self.sources)
        dq.write(self.root/"plan.json", self.plan)
        self.path = self.root/"history.jsonl"
        self.t = 1700000000
        self.rows = [dict(**s, observed=self.t, title="B006 蚂蚁", kind="stock",
                          currency="CNY", price=str(100+i*10)) for i,s in enumerate(self.sources)]

    def load(self, rows):
        self.path.write_text("".join(json.dumps(r)+"\n" for r in rows), encoding="utf8")
        with patch("sys.argv", ["daily_quotes.py", str(self.root), str(self.root), "--history", str(self.path)]), \
                patch("urllib.request.build_opener", side_effect=AssertionError("禁止联网")):
            dq.main()
        return dq.read(self.root/("market-"+self.kit+".json"))["days"]

    def test_history(self):
        rows = self.rows + [dict(r, observed=self.t+86400) for r in self.rows[1:]]
        rows += [dict(r, observed=self.t+86400*2) for r in self.rows[:2]]
        days = self.load(rows)
        self.assertEqual(days, self.load(rows[::-1]))
        self.assertEqual([d["cents"] for d in days], [11500,12000,0])
        self.assertFalse(days[1]["comparable"])
        with self.assertRaises(ValueError):
            self.load([dict(self.rows[0], observed=self.t+1), dict(self.rows[0], price="60")])
        with closing(sqlite3.connect(self.root/"market.sqlite3")) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM observations").fetchone()[0], 9)
        for fields in [dict(kind="deposit"), dict(title="B006 蚂蚁 尾款"),
                       dict(url="https://example.org"), dict(observed=9999999999)]:
            with self.assertRaises(ValueError):
                self.load([dict(self.rows[0], **fields)])

    def test_year(self):
        rows = [dict(r, observed=self.t+d*86400) for d in range(365) for r in self.rows[:3]]
        days = self.load(rows)
        self.assertEqual(len(days), 365)
        self.assertEqual(days[-1]["hour"]-days[0]["hour"], 364*24)
        self.assertTrue(all(d["comparable"] and d["cents"] == 11000 for d in days[1:]))
        # 同店第二笔不能多算一家。
        days = self.load([dict(rows[-1], observed=rows[-1]["observed"]+1, price="90")])
        self.assertEqual((days[-1]["count"], days[-1]["cents"]), (3, 10000))

    def test_daily(self):
        def download(url):
            if url.endswith("robots.txt"):
                return "User-agent: *\nAllow: /"
            shop = url[-1]
            offer = dict(availability="InStock", seller={"name":"店"+shop}, priceCurrency="CNY",
                         price="100.50", **{"@type":"Offer"})
            product = {"@type":"Product", "sku":"其他" if shop=="0" else "B006",
                       "name":"B006 蚂蚁", "offers":offer}
            return '<script type="application/ld+json">'+json.dumps(product)+'</script>'
        with patch.object(fm,"download",side_effect=download), patch.object(fm.time,"sleep"), \
                self.assertRaises(RuntimeError):
            fm.run(self.root,self.root,self.plan,dq.judge)
        days = dq.read(self.root/("market-"+self.kit+".json"))["days"]
        self.assertEqual(days[0]["count"],3)
        self.assertEqual(days[0]["cents"],10050)
        self.assertNotIn("shop",days[0])

    def test_reject(self):
        with patch.object(fm,"download",return_value="User-agent: *\nDisallow: /") as download, \
                self.assertRaises(ValueError):
            fm.fetch(self.sources[0], {})
        self.assertEqual(download.call_count,1)
        dq.write(self.root/"fixed.json", [self.sources[0]]*2)
        with self.assertRaises(ValueError):
            fm.sources(self.root,self.plan)


if __name__ == "__main__":
    unittest.main()
