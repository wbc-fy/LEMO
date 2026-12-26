import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from scripts.ops.catalog import pressure, publish


def stats(cpu=25, mem=560, disk=8500, io=1, stall=0):
    return dict(cpu=cpu, memoryMiB=mem, diskMiB=disk, ioFull=io, memoryFull=stall)


class LoadTests(unittest.TestCase):
    def gate(self, *values):
        with patch.object(pressure.time, "sleep"), patch.object(pressure, "cpu_ticks"), \
                patch.object(pressure, "sample", side_effect=values):
            return pressure.check("scan")

    def test_limits(self):
        self.assertEqual(pressure.limits(stats(), 3), (".35", 8))
        for hour in (0, 1, 2, 6, 7, 23):
            self.assertEqual(pressure.limits(stats(), hour), (".15", 2))
        self.assertEqual(pressure.limits(stats(mem=450), 2), (".15", 2))
        self.assertEqual(pressure.limits(stats(cpu=55), 14), (".15", 2))

    def test_busy_and_recovery(self):
        for values, why in [
            ([stats(mem=399)], "memory"), ([stats(disk=4095)], "disk"),
            ([stats(cpu=70)]*2, "cpu"), ([stats(io=10)]*2, "io_stall"),
            ([stats(stall=5)]*2, "memory_stall"), ([OSError()], "metrics_unavailable"),
        ]:
            with self.assertRaises(pressure.Deferred) as caught:
                self.gate(*values)
            self.assertEqual(caught.exception.event["reason"], why)
        self.assertEqual(self.gate(stats(cpu=97), stats()), stats())
        self.assertEqual(self.gate(stats()), stats())

    def test_running_scan_gets_private_stop_signal(self):
        with tempfile.TemporaryDirectory() as d, patch.object(publish.subprocess, "Popen") as popen, \
                patch.object(publish, "check", side_effect=pressure.Deferred("scan", "cpu", stats(99))):
            proc = popen.return_value.__enter__.return_value
            proc.communicate.side_effect = [subprocess.TimeoutExpired("docker", 1), (b"", None)]
            with self.assertRaises(pressure.Deferred):
                publish.guarded_scan(["docker"], Path(d))
            self.assertTrue((Path(d)/"pause").exists())
            self.assertEqual(proc.communicate.call_count, 2)

    def test_no_writes_under_pressure(self):
        for phase in ["start", "upload", "publish"]:
            def check(stage):
                if stage == phase:
                    raise pressure.Deferred(stage, "memory", stats(mem=350))
                return stats()

            with tempfile.TemporaryDirectory() as d, patch.object(publish, "WORK", Path(d)), \
                    patch.object(publish, "check", side_effect=check), patch.object(publish, "healthy"), \
                    patch.object(publish, "scan", return_value=[{}]) as scan, \
                    patch.object(publish, "stage", return_value=({}, {})), \
                    patch.object(publish, "push") as push, patch.object(publish, "commit") as commit, \
                    patch.object(publish, "expose") as expose, patch.object(publish.os, "umask"):
                publish.cycle()
                self.assertEqual(json.loads((Path(d)/"load.json").read_text())["phase"], phase)
                self.assertEqual(scan.called, phase != "start")
                self.assertEqual(push.called, phase == "publish")
                commit.assert_not_called()
                expose.assert_not_called()

    def test_scan_failure_does_not_mark_covers_failed(self):
        with (
            tempfile.TemporaryDirectory() as d,
            patch.object(publish, "WORK", Path(d)),
            patch.object(publish.os, "chown", create=True),
            patch.object(publish, "snapshot", return_value=[]),
            patch.object(publish, "run", return_value=b"[]"),
            patch.object(publish.recovery, "gallery", return_value={}),
            patch.object(publish.recovery, "plan", return_value=({}, [])),
            patch.object(publish, "cover_error") as covers,
            patch.object(publish, "guarded_scan", side_effect=RuntimeError("sqlite")) as scan,
        ):
            (Path(d)/"hashes").write_bytes(b"")
            with self.assertRaisesRegex(RuntimeError, "sqlite"):
                publish.scan(Path(d), ".35", 8)
            covers.assert_not_called()
            args = scan.call_args.args[0]
            self.assertIn("--read-only", args)
            self.assertIn("--memory=256m", args)
            self.assertIn("SQLITE_TMPDIR=/tmp", args)
            self.assertIn("/tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777", args)

    def test_unhealthy(self):
        with patch.object(publish, "run", return_value=b"healthy\nunhealthy\n"):
            with self.assertRaises(pressure.Deferred):
                publish.healthy("start")


class ImageTests(unittest.TestCase):
    def test_retention(self):
        from scripts.ops.catalog.images import plan
        now = 2000000
        items = {str(i): (i, {f"lemo-web:major{i}-abc12345"}) for i in range(9)}
        items.update({
            "running": (1, {"lemo-pocketbase:before-x"}),
            "new": (now-100, {"lemo-web:catalog-123"}),
            "pinned": (1, {"lemo-web:keep-one"}),
            "shared": (1, {"lemo-web:major2", "third:latest"}),
            "dangling": (1, set()), "unknown": (1, set()),
            "live": (0, {"lemo-web:latest"}),
        })
        known, candidates = plan(items, {"dangling": "lemo-web"}, {"1", "running"}, now)
        self.assertEqual(set(candidates), {"0", "2", "3", "4", "dangling"})
        self.assertNotIn("unknown", known)
        self.assertNotIn("shared", known)
        self.assertEqual(known["running"], "lemo-pocketbase")
