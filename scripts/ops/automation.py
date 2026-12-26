"""只在宿主机运行。固定任务表，不解析来自 Web 的命令、路径、环境变量或日志。"""
import datetime as dt
import http.client
import json
import re
import shutil
import socket
import sqlite3
import subprocess
import time
from pathlib import Path

TASKS = ("catalog", "market", "quotes", "release-archive", "images", "backup-retention", "android-cdn")
CONTROL = TASKS[:3]
ROOT = Path("/opt/lemo/.model-sync/continuous")
DATA = Path("/var/lib/docker/volumes/lemo_pb_data/_data")
ZONE = dt.timezone(dt.timedelta(hours=8))
last_action = {}


def command(*args):
    return subprocess.check_output(args, text=True, timeout=5, stderr=subprocess.DEVNULL).strip()


def unit(key):
    return key if key == "android-cdn" else "lemo-" + key


def states(name):
    fields = "ActiveState,Result,ExecMainExitTimestamp,NextElapseUSecRealtime"
    output = command("systemctl", "show", "-p", fields, name)
    return dict(line.split("=", 1) for line in output.splitlines() if "=" in line)


def change(key, action):
    if key not in CONTROL or action not in ("pause", "resume", "run"):
        return "forbidden"
    name = unit(key)
    if time.monotonic() < last_action.get(key, 0):
        return "busy"
    timer = states(name+".timer")["ActiveState"]
    if timer != ("inactive" if action == "resume" else "active"):
        return "busy"
    if action == "run":
        if states(name+".service")["ActiveState"] not in ("failed", "inactive"):
            return "busy"
        if 3 <= dt.datetime.now(ZONE).hour < 6:
            return "window"
        command("systemctl", "start", "--no-block", name+".service")
    else:
        command("systemctl", "stop" if action == "pause" else "start", name+".timer")
    last_action[key] = time.monotonic() + (300 if action == "run" else 5)
    print("automation", key, action, flush=True)
    return "accepted"


def timestamp(value):
    try:
        return int(dt.datetime.strptime(value[:23], "%a %Y-%m-%d %H:%M:%S").replace(tzinfo=ZONE).timestamp())
    except ValueError:
        return None


def scheduled(key):
    name = unit(key)
    timer, svc = states(name+".timer"), states(name+".service")
    state = "unknown"
    if timer.get("ActiveState") == "inactive":
        state = "paused"
    elif timer.get("ActiveState") == "active":
        if svc.get("ActiveState") in ("active", "activating"):
            state = "running"
        elif svc.get("Result") != "success":
            state = "failed"
        else:
            state = "scheduled"
    row = dict(key=key, state=state, last=timestamp(svc.get("ExecMainExitTimestamp", "")),
               next=timestamp(timer.get("NextElapseUSecRealtime", "")), events=[])
    mode = None
    if key == "catalog":
        row["rounds"] = {kind: dict(completed=0, failed=0) for kind in ("light", "full")}
    lines = command("journalctl", "-q", "-r", "-u", name+".service", "--since=-24h", "-n", "3000" if key == "catalog" else "500",
                    "-o", "json", "--output-fields=MESSAGE", "--no-pager")
    for line in reversed(lines.splitlines()):
        log = json.loads(line)
        msg = log.get("MESSAGE")
        if not isinstance(msg, str):
            continue
        at = int(log["__REALTIME_TIMESTAMP"])//1000000
        event = None
        if "Failed to start " in msg or "Failed with result" in msg:
            event = "failed"
        elif "Cannot find package 'zod'" in msg:
            event = "dependency"
        elif '"status": "deferred"' in msg or '"status":"deferred"' in msg:
            event = "deferred"
        elif msg.startswith("Finished "):
            event = "done"
        # 按启动回执配对。暂缓不算成功，失败后的 systemd 日志不能重复计数。
        if key == "catalog":
            receipt = {}
            if msg.startswith("{") and '"status"' in msg:
                try:
                    receipt = json.loads(msg)
                except ValueError:
                    pass
            status = receipt.get("status")
            if status == "running":
                limit = receipt.get("batchLimit")
                mode = "light" if limit == 2 else "full" if limit in (4, 8) else None
            elif mode and (status in ("completed", "failed") or event == "failed"):
                row["rounds"][mode]["completed" if status == "completed" else "failed"] += 1
                mode = None
            elif status == "deferred" or event == "done":
                mode = None
        if event and (not row["events"] or event != "failed" or row["events"][-1]["result"] != "failed"):
            row["events"].append(dict(at=at, result=event))
        if key == "quotes" and (m := re.search(r"查询 (\d+) 有效款 (\d+) 有效平台报价 (\d+)", msg)):
            row.update(checked=int(m[1]), valid=int(m[2]), offers=int(m[3]))
        if key == "market" and (m := re.search(r"'index': (\d+), 'queued': (\d+), 'tried': (\d+), 'published': (\d+), 'review': (\d+)", msg)):
            row.update(index=int(m[1]), queued=int(m[2]), tried=int(m[3]), published=int(m[4]), review=int(m[5]))
    # 高频轮询会迅速挤掉异常，单独保留最近一次异常。
    row["problem"] = next((e for e in reversed(row["events"]) if e["result"] in ("dependency", "failed")), None)
    if any(e["result"] == "dependency" and row["problem"]["at"]-e["at"] <= 60 for e in row["events"]):
        row["problem"]["result"] = "dependency"
    row["events"] = row["events"][-6:][::-1]
    if not row["last"] and row["events"]:
        row["last"] = row["events"][0]["at"]
    return row


def db_stats():
    db = sqlite3.connect((DATA/"data.db").as_uri()+"?mode=ro", uri=True, timeout=.3)
    try:
        jobs = dict(db.execute("select status,count(*) from upload_jobs group by status"))
        reviews = dict(db.execute("select state,count(*) from lemo_green_jobs where at>? group by state",
                                  (int(time.time()-86400)*1000,)))
        devices = db.execute("select count(*) from push_devices where expires>?", (time.time()*1000,)).fetchone()[0]
        return dict(pending=jobs.get("pending", 0), running=jobs.get("running", 0),
                    failed=jobs.get("failed", 0), errors=reviews.get("error", 0),
                    reviewed=sum(reviews.values()), devices=devices)
    finally:
        db.close()


def catalog():
    scan = json.loads((ROOT/"last-scan.json").read_text())
    daily = json.loads((ROOT/"daily.json").read_text())
    today = dt.datetime.now(ZONE).date().isoformat()
    return dict(inserted=daily["inserted"] if daily["date"] == today else None,
                waiting=sum(r["n"] for r in scan["queue"]), ready=scan["ready"],
                scanned=int((ROOT/"last-scan.json").stat().st_mtime))


def coverage():
    path = ROOT.parent/"quote-pilot/reference.sqlite3"
    db = sqlite3.connect(path.as_uri()+"?mode=ro", uri=True, timeout=.3)
    try:
        hour = int(time.time()//3600)
        return dict(priced=db.execute("select count(distinct kit) from days where hour between ? and ?",
                                      (hour-167, hour)).fetchone()[0])
    finally:
        db.close()


def hooks():
    # 只能证明容器内有调度定义，不能把它当成业务成功回执。
    lines = command("docker", "exec", "lemo-pocketbase-1", "sh", "-c",
                    'grep -h "^cronAdd(" /pb/pb_hooks/*.pb.js')
    found = re.findall(r'^cronAdd\("([a-z_]+)"', lines, re.M)
    return dict(hooks=found)


def cpu():
    def sample():
        v = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
        return sum(v), v[3]+v[4]
    a, b = sample()
    time.sleep(.25)
    c, d = sample()
    return round(100*(1-(d-b)/max(c-a, 1)))


def resources():
    mem = {k: int(v) for k, v in re.findall(r"(MemTotal|MemAvailable):\s+(\d+)", Path("/proc/meminfo").read_text())}
    disk = shutil.disk_usage("/")
    return dict(cpu=cpu(), memory=round(100*(1-mem["MemAvailable"]/mem["MemTotal"])),
                disk=round(100*disk.used/(disk.used+disk.free)), free=disk.free//1048576)


def backup():
    last = Path("/var/lib/docker/volumes/lemo_backup_state/_data/last-success").read_text().strip()
    return dict(oss=int(dt.datetime.fromisoformat(last.replace("Z", "+00:00")).timestamp()),
                backup=int(max(f.stat().st_mtime for f in (DATA/"backups").glob("@auto_*.zip"))))


def containers():
    names = command("docker", "ps", "--format", "{{.Names}}").splitlines()
    return dict(worker="lemo-worker" in names, green="lemo-green-review" in names,
                watcher="lemo-disk-local-disk-watch-1" in names, sync="lemo-backup" in names)


def alerts():
    # 只取配置状态。禁止把 inspect 的整个环境或审核日志返回给网页。
    enabled = command("docker", "exec", "lemo-disk-local-disk-watch-1", "sh", "-c",
                      'if test -n "$LEMO_OPS_WEBHOOK"; then echo yes; else echo no; fi')
    return dict(webhook=enabled == "yes")


def diagnosis():
    logs = subprocess.check_output(["docker", "logs", "--since", "24h", "--tail", "100", "lemo-green-review"],
                                   text=True, stderr=subprocess.STDOUT, timeout=4).splitlines()
    stages = [s.split()[2] for s in logs if re.fullmatch(r"green failure (image|text|download) [a-z]+", s)]
    result = dict(outages=sum(line.startswith("green unavailable") for line in logs))
    if stages:
        result["stage"] = stages[-1]
    return result


def snapshot():
    data = dict(at=int(time.time()), tasks=[])
    for key in TASKS:
        try:
            data["tasks"].append(scheduled(key))
        except Exception:
            data["tasks"].append(dict(key=key, state="unknown", events=[]))
    for fn in (resources, db_stats, catalog, containers, backup, alerts, diagnosis, coverage, hooks):
        try:
            data.update(fn())
        except Exception:
            print("unavailable", fn.__name__, flush=True)
    return data


def admin(token):
    if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{20,4096}", token):
        return False
    conn = http.client.HTTPConnection("127.0.0.1", 8090, timeout=3)
    try:
        conn.request("GET", "/api/lemo/self-flags", headers={"Authorization": "Bearer "+token})
        response = conn.getresponse()
        if response.status != 200:
            return False
        flags = json.loads(response.read(4096))
        until = flags.get("bannedUntil")
        if until and dt.datetime.fromisoformat(until.replace("Z", "+00:00")).timestamp() > time.time():
            return False
        return flags.get("isAdmin") is True and flags.get("isBanned") is False
    finally:
        conn.close()


def serve():
    # systemd 创建 Unix 套接字，串行执行并限制重复触发。无 TCP 监听。
    server = socket.socket(fileno=3)
    while True:
        conn, _ = server.accept()
        with conn:
            conn.settimeout(2)
            try:
                with conn.makefile("rb") as reader:
                    token, request = json.loads(reader.readline(4300))
                if not admin(token):
                    result = dict(result="forbidden")
                elif request == "status":
                    result = snapshot()
                else:
                    key, action = request.split(" ")
                    result = dict(result=change(key, action))
                conn.sendall(json.dumps(result).encode())
            except Exception:
                print("automation request failed", flush=True)


if __name__ == "__main__":
    serve()
