"""离线转换回归，只使用虚构区间和保留地址，不下载数据。"""
import gzip
import hashlib
import json
from pathlib import Path
import runpy
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO

builder = runpy.run_path(str(Path(__file__).with_name("build-ip-regions.py")))


class OfflineDatabaseTest(unittest.TestCase):
    def test_minimise_and_merge(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "dbip-city-lite-2026-12.csv.gz"
            raw = (
                '192.0.2.0,192.0.2.9,AS,CN,Inner Mongolia,"Test,City",1,2\n'
                "192.0.2.10,192.0.2.19,AS,CN,Inner Mongolia,TestCity,3,4\n"
                "192.0.2.21,192.0.2.30,AS,HK,,TestCity,5,6\n"
                "2001:db8::,2001:db8::ff,NA,US,TestState,TestCity,7,8\n"
            ).encode()
            src.write_bytes(gzip.compress(raw))
            out = Path(tmp) / "result"
            with self.assertRaises(ValueError):
                builder["build"](src, out, "2026-12", "0" * 40)
            self.assertFalse(out.exists())
            with redirect_stdout(StringIO()):
                builder["build"](src, out, "2026-12", hashlib.sha1(raw).hexdigest())
            rows = json.loads((out / "4-0.json").read_bytes())
            self.assertEqual(rows, [["c0000200", "c0000213", "CN-NM"], ["c0000215", "c000021e", "CN-HK"]])
            self.assertEqual(json.loads((out / "6-0.json").read_bytes())[0][2], "US")
            self.assertNotIn(b"Test", b"".join(p.read_bytes() for p in out.iterdir()))
            with self.assertRaises(ValueError):
                builder["build"](src, out, "2026-12", hashlib.sha1(raw).hexdigest())


if __name__ == "__main__":
    unittest.main()
