"""在宿主机本地读取现有证据，标准输出只含固定标签、计数和时长。"""
import argparse
import datetime as dt
import json
import math
from pathlib import Path
import re
import sqlite3
import time
import zipfile
from contextlib import closing

HOUR = 3600
DAY = 24 * HOUR
LOG_LIMIT = 16 * 1024 * 1024
ITEM = re.compile(r"/api/collections/(?:owned_models|virtual_collectibles|collection_sets|owned_albums|owned_model_parts)/records(/[A-Za-z0-9_-]{1,64})?")


def timestamp(value):
    instant = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    if instant.tzinfo is None:
        raise ValueError()
    return instant.timestamp()


def age(now, when):
    if not 0 < when <= now:
        raise ValueError()
    return int(now - when)


def cabinet_write(request):
    path = request["uri"].split("?", 1)[0].rstrip("/")
    method = request["method"]
    if path == "/api/lemo/cabinet/stage":
        return method == "PUT"
    item = ITEM.fullmatch(path)
    return item and (method in ("PATCH", "DELETE") if item[1] else method == "POST")


def sync_sample(log, now):
    # 只扫描当前文件的末段。不解析或输出账号、请求参数、正文和错误详情。
    counts = dict(requests=0, rejected=0, conflict409=0, throttled=0, serverErrors=0, invalid=0)
    with log.open("rb") as stream:
        size = stream.seek(0, 2)
        truncated = size > LOG_LIMIT
        stream.seek(max(0, size - LOG_LIMIT))
        data = stream.read(LOG_LIMIT)
    if truncated:
        data = data.partition(b"\n")[2]
    window_start_seen = False
    for line in data.splitlines():
        try:
            if len(line) > 65536:
                raise ValueError()
            row = json.loads(line)
            ts = row["ts"]
            if type(ts) not in (float, int) or not math.isfinite(ts) or not 0 < ts <= now:
                raise ValueError()
            if ts < now - HOUR:
                window_start_seen = True
                continue
            if not cabinet_write(row["request"]):
                continue
            code = row["status"]
            if type(code) is not int or not 200 <= code < 600:
                raise ValueError()
        except (ValueError, TypeError, KeyError, AttributeError, RecursionError, OverflowError):
            counts["invalid"] += 1
            continue
        counts["requests"] += 1
        if code >= 500:
            counts["serverErrors"] += 1
        elif code == 429:
            counts["throttled"] += 1
        elif code == 409:
            counts["conflict409"] += 1
        elif code >= 300:
            counts["rejected"] += 1
    if counts["serverErrors"] or counts["throttled"] or counts["conflict409"] or counts["rejected"]:
        state = "attention"
    elif not counts["requests"] or counts["invalid"] or (truncated and not window_start_seen):
        state = "unknown"
    else:
        state = "ok"
    return dict(state=state, truncated=truncated, **counts)


def query(database, sql, args=()):
    # mode=ro 禁止创建空库，不能用 immutable 忽略仍在写入的 WAL。
    with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True, timeout=1)) as db:
        db.execute("PRAGMA query_only=ON")
        return db.execute(sql, args).fetchone()


def queue(database, now):
    pending, oldest, running, expired, invalid = query(database, """
        SELECT count(*) FILTER(WHERE status='pending'),
               min(created) FILTER(WHERE status='pending'),
               count(*) FILTER(WHERE status='running'),
               count(*) FILTER(WHERE status='running' AND julianday(leaseUntil) <= julianday(?, 'unixepoch')),
               count(*) FILTER(WHERE julianday(CASE WHEN status='pending' THEN created ELSE leaseUntil END) IS NULL)
          FROM upload_jobs WHERE status IN ('pending','running')
    """, (now,))
    wait = 0
    if pending:
        try:
            wait = age(now, timestamp(oldest))
        except (ValueError, AttributeError, OverflowError):
            wait = None
    state = "unknown" if invalid or wait is None else "ok"
    if expired or (wait or 0) >= 15 * 60:
        state = "attention"
    return dict(state=state, pending=pending, running=running, oldestWaitSec=wait,
                expiredLeases=expired, invalidTimes=invalid)


def recovery(database, now):
    row = query(database, """
        SELECT created, payload FROM ops_snapshots WHERE kind='drill' ORDER BY created DESC LIMIT 1
    """)
    if not row:
        return dict(state="unknown", reason="no_drill")
    elapsed = age(now, timestamp(row[0]))
    payload = json.loads(row[1])
    manifest = payload["manifest"]
    checked, missing = manifest["checked"], manifest["missing"]
    if type(checked) is not int or type(missing) is not int or min(checked, missing) < 0:
        raise ValueError()
    # 生产新增记录导致总数不同并不代表恢复失败。按 recovery-drill.sh 的真实验收条件判断。
    verified = (payload["integrity"] == "ok" and payload["fileRefOk"] is True and
                payload["storageFrom"] == "oss-backup" and checked > 0 and missing == 0)
    return dict(state="ok" if verified and elapsed < 30 * DAY else "attention",
                ageSec=elapsed, verified=verified, checked=checked, missing=missing)


def local_backup(data, now):
    # 只读取最新归档的目录。损坏或空的新备份不能回退到旧包并显示正常。
    latest = max((data / "backups").glob("*.zip"), key=lambda path: path.stat().st_mtime)
    result = freshness(now, latest.stat().st_mtime, DAY)
    try:
        with zipfile.ZipFile(latest) as archive:
            present = archive.getinfo("data.db").file_size > 0
    except (KeyError, zipfile.BadZipFile):
        present = False
    if not present:
        result["state"] = "attention"
    return dict(result, hasDatabase=present)


def freshness(now, when, limit):
    elapsed = age(now, when)
    return dict(state="ok" if elapsed < limit else "attention", ageSec=elapsed)


def report(data, marker, log, now):
    db = data / "data.db"
    checks = {
        "cabinetWrite1h": lambda: sync_sample(log, now),
        "uploadJobs": lambda: queue(db, now),
        "localBackup": lambda: local_backup(data, now),
        "offsiteCopy": lambda: freshness(now, timestamp(marker.read_text(encoding="ascii").strip()), 26 * HOUR),
        "productionDrill": lambda: recovery(db, now),
    }
    results = {}
    for key, check in checks.items():
        try:
            results[key] = check()
        except (OSError, sqlite3.Error, ValueError, TypeError, KeyError, AttributeError, OverflowError, RecursionError):
            results[key] = dict(state="unknown", reason="missing_or_invalid")
    return results


def exit_code(results):
    states = {result["state"] for result in results.values()}
    return 1 if "attention" in states else 2 if "unknown" in states else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pb-data", type=Path, required=True)
    parser.add_argument("--last-success", type=Path, required=True)
    parser.add_argument("--api-log", type=Path, required=True)
    args = parser.parse_args()
    now = time.time()
    result = report(args.pb_data, args.last_success, args.api_log, now)
    print(json.dumps(dict(at=int(now), checks=result)))
    raise SystemExit(exit_code(result))
