"""独立导购历史。不给现货库、最低价快照或线上接口写数据。"""
import argparse
from contextlib import closing
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import runpy
import sqlite3
import subprocess

BEIJING = timezone(timedelta(hours=8))
HERE = Path(__file__).resolve().parent
quotes = runpy.run_path(str(HERE / "daily_quotes.py"))
SCHEMA = """
CREATE TABLE IF NOT EXISTS guide_checks (
    day TEXT NOT NULL, kit TEXT NOT NULL, shop TEXT NOT NULL, mall TEXT NOT NULL,
    url TEXT NOT NULL, title TEXT NOT NULL, observed INTEGER NOT NULL,
    label TEXT, cents INTEGER, promo INTEGER, reason TEXT,
    PRIMARY KEY(day,url)
);
CREATE INDEX IF NOT EXISTS guide_by_kit ON guide_checks(kit,day);
"""


def accepted(model, pin, result):
    if result.get("reason"):
        return result["reason"]
    if result.get("shop") != pin["shop"] or result.get("title") != pin["title"]:
        return "商品或店铺变化"
    cents = result.get("referenceCents")
    if type(cents) is not int or result.get("label") not in ("在售价", "低价", "优惠价"):
        return "价格未知"
    offer = {"price": f"{cents//100}.{cents%100:02d}", "title": result["title"]}
    verdict = quotes["judge"](model, offer)
    return None if verdict == cents else verdict


def collect(root, node):
    plans = {p["kit"]: p for p in quotes["load_plan"](root)}
    pins = quotes["read"](root / "watch.json")
    if not 1 <= len(pins) <= 300 or len({p["url"] for p in pins}) != len(pins):
        raise ValueError("清单为空、过长或重复")
    for pin in pins:
        if pin["kit"] not in plans or not all(pin[k].strip() for k in ("shop", "mall", "title", "url")):
            raise ValueError("商品或型号缺失")
    with closing(sqlite3.connect(root / "guides.sqlite3")) as db:
        db.executescript(SCHEMA)
        day = datetime.now(BEIJING).date().isoformat()
        done = {r[0] for r in db.execute("SELECT url FROM guide_checks WHERE day=?", (day,))}
        pending = [p for p in pins if p["url"] not in done]
        if pending:
            command = [node, str(HERE / "guide-pages.mjs")]
            proc = subprocess.run(command, input=json.dumps(pending).encode(), capture_output=True,
                                  creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), timeout=3600)
            results = [json.loads(line) for line in proc.stdout.splitlines()]
            if proc.returncode or len(results) != len(pending):
                raise RuntimeError("导购读取进程未完成")
            with db:
                for pin, result in zip(pending, results):
                    if result["url"] != pin["url"]:
                        raise ValueError("清单顺序变化")
                    observed = result["observed"]
                    actual = datetime.fromtimestamp(observed / 1000, BEIJING).date().isoformat()
                    reason = accepted(plans[pin["kit"]], pin, result)
                    db.execute("INSERT OR IGNORE INTO guide_checks VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                               (actual, pin["kit"], pin["shop"], pin["mall"], pin["url"], pin["title"],
                                observed, result.get("label") if not reason else None,
                                result.get("referenceCents") if not reason else None,
                                result.get("promoCents") if not reason else None, reason))
        db.row_factory = sqlite3.Row
        records = [dict(r) for r in db.execute("SELECT * FROM guide_checks WHERE day=? ORDER BY kit,shop", (day,))]
        counts = {kit:len({r["shop"] for r in records if r["kit"] == kit and r["cents"]}) for kit in plans}
        quotes["write"](root / ("guides-" + day + ".json"), {"day": day, "shops": counts, "records": records})
        return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--node", default="node")
    args = parser.parse_args()
    os.umask(0o077)
    with (args.root / "guide.lock").open("a") as lock:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        counts = collect(args.root, args.node)
        print(counts)
        if not any(counts.values()):
            raise SystemExit(2)
