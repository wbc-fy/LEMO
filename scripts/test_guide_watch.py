"""只使用临时文件和本地响应，不访问导购站。"""
import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import datetime
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch

import guide_watch as watch


class GuideWatchTest(unittest.TestCase):
    def test_independent(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            kit = "b"*15
            plan = dict(kit=kit, name="哪吒", keyword="哪吒", require=["哪吒"], low=100, high=300)
            pins = [dict(kit=kit, title="哪吒", shop="模型店", mall="淘宝",
                         url=f"https://tao.hooos.com/goods_{i}.html") for i in range(3)]
            write = watch.quotes["write"]
            write(root/"watch.json", pins)
            write(root/"plan.json", [plan])
            now = int(datetime.now().timestamp()*1000)
            data = [dict(p, observed=now, referenceCents=15000, label="在售价", promoCents=13900)
                    for p in pins]
            data[-1]["title"] = "另一款"
            reply = CompletedProcess([], 0, "\n".join(map(json.dumps, data)).encode())
            with patch.object(watch.subprocess, "run", return_value=reply) as run:
                for _ in range(2):
                    self.assertEqual(watch.collect(root, "node"), {kit:1})
                self.assertEqual(run.call_count, 1)
            self.assertFalse((root/"market.sqlite3").exists())
            with closing(sqlite3.connect(root/"guides.sqlite3")) as db:
                row = db.execute("SELECT count(*),count(cents),count(reason),min(promo) FROM guide_checks").fetchone()
                self.assertEqual(row, (3,2,1,13900))

    def test_denied(self):
        pin = dict(shop="模型店", title="哪吒 定金")
        plan = dict(name="哪吒", require=["哪吒"], low=1, high=300)
        result = dict(pin, label="低价", referenceCents=2000)
        self.assertTrue(watch.accepted(plan,pin,result))
        self.assertTrue(watch.accepted(plan,pin,dict(result, shop="其他店")))


if __name__ == "__main__":
    unittest.main()
