import datetime as dt
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
import zipfile
from unittest.mock import patch

from scripts.ops import project_health as health

NOW = 1_800_000_000
SECRET = "private-8192"


def date(offset=0):
    instant = dt.datetime.fromtimestamp(NOW + offset, dt.timezone.utc)
    return instant.strftime("%Y-%m-%d %H:%M:%S.000Z")


def event(code=200, offset=-1, method="PATCH", uri="/api/collections/owned_models/records/" + SECRET):
    return json.dumps(dict(ts=NOW + offset, status=code, request=dict(
        method=method, uri=uri + "?token=" + SECRET, headers=dict(Authorization=SECRET))))


class Health(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.path = self.root / "data.db"
        self.db = sqlite3.connect(self.path)
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE upload_jobs(status TEXT, created TEXT, leaseUntil TEXT);
            CREATE TABLE ops_snapshots(kind TEXT, created TEXT, payload TEXT);
        """)
        self.good = dict(integrity="ok", fileRefOk=True, storageFrom="oss-backup",
                         manifest=dict(checked=2, missing=0), match=False)
        self.drill(-120, self.good)
        self.log = self.root / "access.log"
        self.marker = self.root / "last-success"
        self.archive = self.root / "backups" / "sample.zip"
        self.archive.parent.mkdir()
        with zipfile.ZipFile(self.archive, "w") as archive:
            archive.writestr("data.db", b"synthetic")
        os.utime(self.archive, (NOW - 240, NOW - 240))
        self.marker.write_text(date(-30))
        self.log.write_text(event())

    def drill(self, offset, payload):
        self.db.execute("INSERT INTO ops_snapshots VALUES ('drill',?,?)", (date(offset), json.dumps(payload)))
        self.db.commit()

    def result(self):
        return health.report(self.root, self.marker, self.log, NOW)

    def test_read_only_and_private(self):
        before = {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()}
        result = self.result()
        self.assertEqual(health.exit_code(result), 0)
        self.assertNotIn(SECRET, json.dumps(result))
        self.assertEqual(before, {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()})
        with self.assertRaises(sqlite3.OperationalError):
            health.query(self.path, "DELETE FROM ops_snapshots")

    def test_no_data_is_not_success_and_does_not_create_db(self):
        empty = self.root / "absent"
        code = subprocess.run([sys.executable, "-B", health.__file__, "--pb-data", str(empty),
                               "--api-log", str(empty), "--last-success", str(empty)],
                              capture_output=True, timeout=10)
        self.assertEqual(code.returncode, 2)
        self.assertTrue(all(x["state"] == "unknown" for x in json.loads(code.stdout)["checks"].values()))
        self.assertFalse(empty.exists())

    def test_sync_only_counts_relevant_writes(self):
        self.log.write_text("\n".join([event(503), event(409), event(400), event(429), event(500, -3601),
                                       event(500, method="GET"), event(201, method="POST", uri="/api/collections/collection_sets/records"),
                                       event(400, uri="/api/collections/users/records/x"), SECRET]))
        result = self.result()
        self.assertEqual(result["cabinetWrite1h"], dict(state="attention", requests=5, rejected=1, conflict409=1,
                                                      throttled=1, serverErrors=1, invalid=1, truncated=False))
        self.assertNotIn(SECRET, json.dumps(result))
        self.assertEqual(health.exit_code(result), 1)

    def test_incomplete_or_empty_window_is_unknown(self):
        for value in ["", SECRET + "\n" + event(), event(offset=-3700), event(offset=60)]:
            self.log.write_text(value)
            self.assertEqual(self.result()["cabinetWrite1h"]["state"], "unknown")
        self.log.write_text(event() + "\n" + event())
        with patch.object(health, "LOG_LIMIT", len(event()) + 4):
            sample = self.result()["cabinetWrite1h"]
        self.assertEqual((sample["requests"], sample["state"]), (1, "unknown"))
        self.log.write_text("\n".join([event(), event(offset=-3700), event()]))
        with patch.object(health, "LOG_LIMIT", len(event()) * 2 + 32):
            sample = self.result()["cabinetWrite1h"]
        self.assertEqual((sample["requests"], sample["state"]), (1, "ok"))

    def test_broken_latest_archive_does_not_fall_back(self):
        newer = self.archive.with_name("later.zip")
        for content in [b"", b"broken"]:
            newer.write_bytes(content)
            os.utime(newer, (NOW - 60, NOW - 60))
            self.assertEqual(self.result()["localBackup"],
                             dict(state="attention", ageSec=60, hasDatabase=False))
        with zipfile.ZipFile(newer, "w") as archive:
            archive.writestr("file.txt", SECRET)
        os.utime(newer, (NOW - 60, NOW - 60))
        self.assertEqual(self.result()["localBackup"]["state"], "attention")

    def test_backlog_and_expired_leases(self):
        self.db.executemany("INSERT INTO upload_jobs VALUES (?,?,?)", [
            ("pending", date(-900), ""), ("pending", date(-5), ""),
            ("running", date(-15), date(-1)), ("running", date(-9), date(60)), ("failed", date(-950), "")])
        self.db.commit()
        self.assertEqual(self.result()["uploadJobs"], dict(state="attention", pending=2, running=2,
                                                          expiredLeases=1, oldestWaitSec=900, invalidTimes=0))
        self.db.execute("UPDATE upload_jobs SET leaseUntil='' WHERE status='running'")
        self.db.execute("DELETE FROM upload_jobs WHERE status='pending'")
        self.db.commit()
        self.assertEqual(self.result()["uploadJobs"]["state"], "unknown")

    def test_copy_is_not_a_drill(self):
        self.drill(-40, {**self.good, "manifest": dict(checked=3, missing=1)})
        result = self.result()
        self.assertEqual(result["offsiteCopy"]["state"], "ok")
        self.assertEqual(result["productionDrill"]["state"], "attention")
        self.drill(-30, {**self.good, "fileRefOk": "false"})
        self.assertFalse(self.result()["productionDrill"]["verified"])
        self.drill(-20, {**self.good, "storageFrom": "production"})
        self.assertFalse(self.result()["productionDrill"]["verified"])
        self.drill(-10, {**self.good, "manifest": None})
        self.assertEqual(self.result()["productionDrill"]["state"], "unknown")

    def test_age_and_partial_sources(self):
        os.utime(self.archive, (NOW - health.DAY, NOW - health.DAY))
        self.marker.write_text(date(-26 * health.HOUR))
        self.db.execute("UPDATE ops_snapshots SET created=?", (date(-30 * health.DAY),))
        self.db.commit()
        self.log.unlink()
        result = self.result()
        for key in ["localBackup", "offsiteCopy", "productionDrill"]:
            self.assertEqual(result[key]["state"], "attention")
        self.assertEqual(health.exit_code(result), 1)
        self.db.execute("DELETE FROM ops_snapshots")
        self.db.commit()
        self.assertEqual(self.result()["productionDrill"]["reason"], "no_drill")
        self.assertEqual(self.result()["uploadJobs"]["state"], "ok")
