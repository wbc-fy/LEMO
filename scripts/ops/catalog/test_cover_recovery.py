import subprocess
import tempfile
import unittest
from pathlib import Path
from scripts.ops.catalog import cover_recovery as recovery


def kit(uid):
    return {**dict.fromkeys(recovery.FIELDS, ""), "id": uid, "brand": "万代", "photo": "[]",
            "photoCredit": "", "photoSourceUrl": "", "name": "元祖",
            "sourceUrl": "https://manual.bandai-hobby.net/menus/detail/1004"}


class CoverTests(unittest.TestCase):
    def test_scan_imports_without_web_packages(self):
        # 复现采集镜像只有 sharp、没有 Web 表单依赖的运行环境。
        subprocess.run(["node", "--experimental-strip-types", "--input-type=module", "-e", """
            import {registerHooks} from "node:module";
            registerHooks({resolve(name,ctx,next) {
              if (name === 'zod') throw Error('unexpected web dependency');
              return next(name,ctx);
            }});
            await import('./scripts/lib/kit-coverage.mjs');
            await import('./scripts/lib/cover-recovery.mjs');
        """], check=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    def test_inventory(self):
        a, b, c, d, e = map(kit, "abcde")
        a["photo"] = '["old.jpg"]'
        covers = {"b": b, "c": dict(c, name="异色版")}
        gaps, tasks = recovery.plan([a, b, c, d, e], covers, {}, {}, [], 1, 100000)
        self.assertEqual(set(gaps), {"c", "d", "e"})
        self.assertEqual(tasks[0]["row"]["id"], "d")
        gaps["d"]["checked"] = 100000
        _, tasks = recovery.plan([c, d, e], covers, gaps, {}, [], 1, 100010)
        self.assertEqual(tasks[0]["row"]["id"], "e")

    def test_recheck(self):
        row = kit("a")
        sha = recovery.sha(b"checked")
        grant = dict(row=recovery.identity(row), image="url", title="name", sha=sha, license="test")
        _, tasks = recovery.plan([row], {}, {}, {"a": grant}, [], 1, 100000)
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/(sha+".jpg")
            path.write_bytes(b"checked")

            def verify(current=row, covers=None, hashes=None):
                return recovery.verified(tasks[0], grant, current, covers or {}, Path(d), hashes or set())

            self.assertTrue(verify())
            self.assertFalse(verify(dict(row, version="限定版")))
            self.assertFalse(verify(dict(row, photo='["user.jpg"]')))
            self.assertFalse(verify(covers={"a": row}))
            self.assertFalse(verify(hashes={sha}))
            path.write_bytes(b"changed")
            self.assertFalse(verify())

    def test_no_grant_for_changed_version(self):
        row = kit("a")
        grant = dict(row=recovery.identity(row), license="test", sha="f"*64)
        row["version"] = "透明版"
        _, tasks = recovery.plan([row], {}, {}, {"a": grant}, [], 1, 100000)
        self.assertIsNone(tasks[0]["approval"])
