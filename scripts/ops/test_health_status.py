import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

from scripts.ops import health_status as status
from scripts.ops.project_health import report

NOW = 1_800_000_000
HERE = Path(__file__).parent


def sample(at=NOW, **changes):
    checks = {key: {"state": changes.get(key, "ok")} for key in status.KEYS}
    return json.dumps({"at": at, "checks": checks, "secret": "private-sample"}).encode()


class HealthStatus(unittest.TestCase):
    def test_status_and_privacy(self):
        for raw, code in [(sample(), 0), (sample(uploadJobs="attention"), 1),
                          (sample(cabinetWrite1h="unknown"), 2)]:
            actual, summary = status.summarize(raw, NOW)
            self.assertEqual(actual, code)
            self.assertNotIn("private-sample", json.dumps(summary))
        code, summary = status.summarize(sample(uploadJobs="attention", localBackup="unknown"), NOW)
        self.assertEqual(code, 1)
        self.assertEqual(summary["attention"], ["uploadJobs"])
        self.assertEqual(summary["unknown"], ["localBackup"])

    def test_missed_interval_or_future_cannot_be_green(self):
        self.assertEqual(status.summarize(sample(NOW - 1199), NOW)[0], 0)
        self.assertEqual(status.summarize(sample(NOW - 1200), NOW), (3, {"state": "stale", "ageSec": 1200}))
        self.assertEqual(status.summarize(sample(NOW + 1), NOW)[0], 3)

    def test_missing_incomplete_and_invalid(self):
        for raw in [b"", b"{", b"null", b"private-sample", sample(True), sample(localBackup="private-sample"),
                    sample() + b" " * status.MAX_BYTES, b'{"at": 1, "checks": {}}']:
            self.assertEqual(status.summarize(raw, NOW), (3, {"state": "invalid"}))
        with tempfile.TemporaryDirectory() as folder:
            missing = Path(folder) / "private-sample"
            result = subprocess.run([sys.executable, "-IB", status.__file__, str(missing)],
                                    capture_output=True, timeout=10)
            self.assertEqual(result.returncode, 3)
            self.assertEqual(json.loads(result.stdout), {"state": "unavailable"})
            self.assertFalse(result.stderr)
            self.assertFalse(missing.exists())

    def test_report_contract_and_stdin(self):
        with tempfile.TemporaryDirectory() as folder:
            missing = Path(folder) / "missing"
            checks = report(missing, missing, missing, NOW)
        self.assertEqual(set(checks), set(status.KEYS))
        raw = json.dumps({"at": int(time.time()), "checks": checks}).encode()
        result = subprocess.run([sys.executable, "-IB", status.__file__, "-"],
                                input=raw, capture_output=True, timeout=10)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(json.loads(result.stdout)["unknown"], list(status.KEYS))

    def test_schedule_and_read_only_boundaries(self):
        timer = (HERE / "lemo-project-health.timer").read_text(encoding="utf8").splitlines()
        self.assertIn("OnCalendar=*-*-* *:04,19,34,49:00", timer)
        self.assertIn("Persistent=yes", timer)
        self.assertIn("Unit=lemo-project-health.service", timer)
        unit = (HERE / "lemo-project-health.service").read_text(encoding="utf8").splitlines()
        for line in ["Type=oneshot", "DynamicUser=yes", "ProtectSystem=strict", "PrivateNetwork=yes",
                     "RestrictAddressFamilies=AF_UNIX", "CapabilityBoundingSet=", "NoNewPrivileges=yes",
                     "SuccessExitStatus=1 2", "UMask=0077", "StateDirectoryMode=0700", "CPUQuota=10%",
                     "MemoryMax=160M", "TimeoutStartSec=60s"]:
            self.assertIn(line, unit)
        self.assertFalse(any(line.startswith(("BindPaths=", "ReadWritePaths=", "EnvironmentFile=",
                                              "OnFailure=", "Restart=")) for line in unit))
        sources = [s.split(":", 1)[0].split("/_data/")[-1] for s in unit if s.startswith("BindReadOnlyPaths=")]
        self.assertCountEqual(sources, ["data.db", "data.db-wal", "data.db-shm", "backups",
                                        "last-success", "access-api.log"])
        commands = [s for s in unit if s.startswith("Exec")]
        self.assertEqual(len(commands), 4)
        self.assertIn("python3 -IB /usr/local/lib/lemo/project_health.py", commands[0])
        self.assertIn("> /var/lib/lemo-project-health/.pending", commands[0])
        self.assertIn("test -s", commands[1])
        for name in status.KEYS:
            self.assertIn('"' + name + '"', commands[2])
        self.assertIn("jq -cse", commands[2])
        self.assertTrue(commands[3].endswith("mv -fT /var/lib/lemo-project-health/.pending " + str(status.REPORT).replace("\\", "/")))
