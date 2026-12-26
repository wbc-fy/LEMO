"""运行 python -B scripts/test_daily_quotes.py，测试不请求电商接口。"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import daily_quotes as dq


class DailyTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.model = dict(kit="a"*15, name="B006 蚂蚁", keyword="冰感工作室 蚂蚁 B006",
                          require=["冰感工作室|SexyIce", "蚂蚁", "B006"], low=180, high=1500)
        self.offer = dict(platform="pinduoduo", title="冰感工作室 B006 蚂蚁 现货", price="414.01")

    def test_hot_kits(self):
        plan = [dict(self.model, kit=f"{i:015}") for i in range(100)]
        dq.write(self.root / "plan.json", plan)
        dq.publish_hot_kits(self.root, dq.load_plan(self.root))
        path = self.root / "hot-kits.json"
        self.assertEqual(dq.read(path), [m["kit"] for m in plan])
        dq.publish_hot_kits(self.root, plan[:10])
        self.assertEqual(len(dq.read(path)), 100)

    def test_judge(self):
        for extra in ["预定", "订金", "尾款", "配件", "祖国版", "拆封", "任选", "补件", "代拼", "水贴"]:
            self.assertIsInstance(dq.judge(self.model, dict(self.offer, title=self.offer["title"]+extra)), str)
        for price in ["0", "NaN", "Infinity", "10.00", "9999", "414.019"]:
            self.assertIsInstance(dq.judge(self.model, dict(self.offer, price=price)), str)
        self.assertEqual(dq.judge(self.model, self.offer), 41401)
        self.assertIsInstance(dq.judge(self.model, dict(self.offer, title="冰感蚂蚁T恤")), str)

    def test_fixed_titles(self):
        hg = dict(self.model, grade="HG", scale="1/144", require=["万代", "阿斯塔隆"])
        title = "迅合行 万代拼装模型 HG 1/144 可变形新世纪高达X 阿斯塔隆"
        self.assertEqual(dq.judge(hg, dict(self.offer, title=title)), 41401)
        for extra in ["代拼", "代拼装服务", "代工", "代组", "非万代拼装"]:
            self.assertIsInstance(dq.judge(hg, dict(self.offer, title=title+extra)), str)
        mgex = dict(self.model, grade="MGEX", scale="1/100", require=["万代","强袭自由"], exclude=["2.0"])
        title = "万代MGEX 1/100 SEED STRIKE FREEDOM X20A强袭自由高达 拼装模型"
        self.assertEqual(dq.judge(mgex, dict(self.offer, title=title)), 41401)
        self.assertEqual(dq.judge(mgex, dict(self.offer, title=title+" Ver.２．０")), "冲突型号")
        self.assertFalse(dq.matches("X20A", ["2.0"]))
        model = dict(self.model, require=["摩动核","MNP-XH04","哪吒"])
        title = "摩动核拼装哪吒手办 MNP-XH04 六臂合金骨架 莲花地台多武器模型"
        self.assertEqual(dq.judge(model, dict(self.offer, title=title)), 41401)
        for bad in [title+"补件",title+"地台单卖",title+"仅售",title+"定金", "摩动核哪吒 MNP-XH04 莲花地台"]:
            self.assertIsInstance(dq.judge(model, dict(self.offer, title=bad)), str)

    def test_versions(self):
        fig = dict(self.model, name="figma 626-DX", require=["FIGMA", "林克"], figma="626")
        for title in ["figma 林克 626", "figma 林克 626DX 628", "figma 1626DX 林克"]:
            self.assertIsInstance(dq.judge(fig, dict(self.offer, title=title)), str)
        self.assertEqual(dq.judge(fig, dict(self.offer, title="figma 626-DX 林克")), 41401)
        mg = dict(self.model, grade="MG", scale="1/100", require=["万代", "自由"], exclude=["强袭"])
        for title in ["万代 MGEX 自由", "万代 MG HG 自由", "万代 MG 自由1/144", "万代 MG 强袭自由"]:
            self.assertIsInstance(dq.judge(mg, dict(self.offer, title=title)), str)

    def test_english_grade_boundaries(self):
        for grade, name in [("RG", "Freedom Gundam"), ("MG", "Noir Gundam"), ("MG", "RGM-79")]:
            model = dict(self.model, grade=grade, scale="1/100", require=["万代", grade])
            title = "万代 " + grade + " " + name
            self.assertEqual(dq.judge(model, dict(self.offer, title=title)), 41401)
            self.assertIsInstance(dq.judge(model, dict(self.offer, title=title+" MGHG")), str)
        self.assertIsInstance(dq.judge(model, dict(self.offer, title="万代 Freedom Gundam")), str)

        pgu = dict(self.model, grade="PGU", scale="1/60", require=["万代", "PGU"])
        self.assertEqual(dq.judge(pgu, dict(self.offer, title="万代 PG UNLEA SHED 1/60 PGU")), 41401)

    def test_missing_number(self):
        fig = dict(self.model, name="figma 658-DX 芙莉莲", figma="658",
                   require=["figma", "芙莉莲"], without_number=["现货", "DX Edition"])
        title = "GSC 现货 figma 芙莉莲 DX Edition"
        self.assertEqual(dq.judge(fig, dict(self.offer, title=title)), 41401)
        for other in [title+" 普通版", title+" 659", title+" 658 标准版", title[4:], title.replace("现货", "")]:
            self.assertIsInstance(dq.judge(fig, dict(self.offer, title=other)), str)
        fig.pop("without_number")
        self.assertIsInstance(dq.judge(fig, dict(self.offer, title=title)), str)

    def test_scale_notation(self):
        hg = dict(self.model, grade="HG", scale="1/144", require=["万代", "地狱死神"])
        for size in ["1:100", "1∶100", "１：６０", "1 / 100", "1/144 1:100"]:
            offer = dict(self.offer, title="万代 HG 地狱死神 " + size)
            self.assertEqual(dq.judge(hg, offer), "比例不符")
        self.assertEqual(dq.judge(hg, dict(self.offer, title="万代 HG 1：144 地狱死神")), 41401)

    def test_minimum_and_daily_deduplication(self):
        offers = [self.offer, dict(self.offer, price="525"), dict(self.offer, platform="jd", price="500")]
        with patch.object(dq, "search", return_value=offers) as call:
            for _ in range(2):
                rows = dq.capture(self.root, [self.model], dq.day())
            call.assert_called_once()
        result = dq.select([self.model], rows)
        self.assertEqual({v["platform"]: v["cents"] for v in result}, {"pinduoduo":41401, "jd":50000})
        dq.publish(self.root, dq.day(), result)
        dq.publish(self.root, dq.day(), result)
        with self.assertRaises(FileExistsError):
            dq.publish(self.root, dq.day(), result[:1])
        self.assertEqual(json.loads(next(self.root.glob("all-*.json")).read_text())["offers"], result)
        with self.assertRaises(RuntimeError):
            dq.publish(self.root, dq.day()-24, result)
        with self.assertRaises(RuntimeError):
            dq.publish(self.root, dq.day(), [])

    def test_mixed_models(self):
        other = dict(self.model, kit="b"*15)
        row = dict(keyword=self.model["keyword"], offers=[self.offer])
        self.assertFalse(dq.select([self.model, other], {m["kit"]:row for m in (other, self.model)}))

    def test_stop_on_limit(self):
        import urllib.error
        error = urllib.error.HTTPError(dq.API, 429, "limit", {}, None)
        with patch.object(dq, "search", side_effect=error) as call:
            rows = dq.capture(self.root, [self.model, dict(self.model, kit="b"*15)], dq.day())
            call.assert_called_once()
            self.assertFalse(dq.select([self.model], rows))


if __name__ == "__main__":
    unittest.main()
