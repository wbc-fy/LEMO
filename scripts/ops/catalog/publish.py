"""Run from /opt/lemo. The unprivileged crawler never gets Docker access or credentials."""
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import tempfile
import time

if __package__:
    from . import cover_recovery as recovery
    from .pressure import Deferred, check, limits
else:
    import cover_recovery as recovery
    from pressure import Deferred, check, limits

ROOT = Path.cwd()
OPS = ROOT / "scripts/ops/catalog"
SYNC = ROOT / ".model-sync"
WORK = SYNC / "continuous"
PUBLIC = SYNC / "public-covers"
DB = "file:/var/lib/docker/volumes/lemo_pb_data/_data/data.db?mode=ro"
WEB = ["docker", "exec", "-i", "lemo-web-1", "node", "-e"]
PB = ["docker", "compose", "exec", "-T", "pocketbase"]


def require(ok, message):
    if not ok:
        raise ValueError(message)


def run(args, data=b"", timeout=90):
    return subprocess.run(args, input=data, stdout=subprocess.PIPE, check=True, timeout=timeout).stdout


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def atomic(path, data, public=False):
    temp = path.with_suffix(path.suffix + ".new")
    temp.write_bytes(data)
    if public:
        temp.chmod(0o644)
    temp.replace(path)


def snapshot():
    with sqlite3.connect(DB, uri=True, timeout=5) as db:
        db.row_factory = sqlite3.Row
        return [dict(row) for row in db.execute(
            "SELECT id,name,brand,sourceUrl,manualUrl,jan,extraBarcodes,aliases,englishName,productNo,grade,scale,version,productType,"
            "photo,photoCredit,photoSourceUrl FROM kits")]


def guarded_scan(args, inputs):
    # 仅在本轮独占的只读输入挂载中发出退让信号，避免按容器名误停其他任务。
    deadline = time.monotonic()+600
    with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE) as proc:
        try:
            while time.monotonic() < deadline:
                try:
                    output, _ = proc.communicate(timeout=1)
                except subprocess.TimeoutExpired:
                    check("scan")
                    continue
                if proc.returncode:
                    raise subprocess.CalledProcessError(proc.returncode, args)
                return output
            raise subprocess.TimeoutExpired(args, 600)
        except (Deferred, subprocess.TimeoutExpired):
            (inputs/"pause").touch()
            try:
                proc.communicate(timeout=20)
            except subprocess.TimeoutExpired:
                proc.terminate()
                proc.communicate(timeout=10)
            raise


def cover_error():
    print("存量补图失败，请检查清单、授权和档案", flush=True)
    atomic(PUBLIC/"cover-status.json", encode(dict(status="failed", at=int(time.time()))), True)


def finish_covers(output, tasks, gaps, total):
    path = output/"cover-results.json"
    require(not path.is_symlink() and path.is_file() and path.stat().st_size < 100000, "invalid cover results")
    results = json.loads(path.read_bytes())
    require(len(results) == len(tasks), "incomplete cover scan")
    current = {r["id"]: r for r in snapshot()}
    covers = recovery.gallery(ROOT, PUBLIC)
    hashes = set((WORK/"hashes").read_text().split())
    approvals = recovery.read(WORK/"cover-approvals.json")
    batch = []
    now = int(time.time())
    for task, result in zip(tasks, results):
        uid = task["row"]["id"]
        require(result["id"] == uid, "wrong target")
        gaps[uid] = dict(result, checked=now, row=task["row"], approved=(task["approval"] or {}).get("sha"))
        if result.get("sha"):
            grant = approvals.get(uid, {})
            require(grant.get("license") and grant.get("row") == task["row"] and task["approval"] and
                    all(grant.get(k) == v for k, v in task["approval"].items()) and
                    recovery.verified(task, result, current.get(uid), covers, output, hashes), "cover conflict")
            site = "万代说明书" if task["row"]["sourceUrl"].startswith("https://manual.") else "BANDAI SPIRITS"
            batch.append(dict(row=task["row"], sha=result["sha"], site=site, sku=result.get("sku")))
            hashes.add(result["sha"])
    day = time.strftime("%Y-%m-%d", time.gmtime(now+28800))
    ledger = WORK/("covers-"+day+".json")
    filled = recovery.read(ledger)
    if batch:
        check("cover")
        healthy("cover")
        attach(output, batch)
        atomic(WORK/"hashes", ("\n".join(sorted(hashes))+"\n").encode())
        for item in batch:
            uid = item["row"]["id"]
            filled[uid] = dict(gaps.pop(uid), license=approvals[uid]["license"])
        atomic(ledger, encode(filled))
    atomic(WORK/"missing.json", encode(gaps))
    atomic(PUBLIC/"cover-status.json", encode(recovery.summary(total, gaps, len(filled), "completed")), True)


def attach(output, batch):
    remote = "/tmp/lemo-cycle"
    version = digest(encode(batch))
    migrations = remote+"/"+version
    run(PB+["mkdir", "-p", migrations])
    payload = output.parent/"covers.json"
    atomic(payload, encode(batch))
    files = [item["sha"]+".jpg" for item in batch]
    try:
        for src, dest in [(payload, remote+"/covers.json"),
                          (OPS/"attach-cover.js", migrations+"/1810000001_covers_"+version+".js"),
                          *((output/name, remote+"/"+name) for name in files)]:
            run(["docker","compose","cp",str(src),"pocketbase:"+dest])
        run(PB+["/pb/pocketbase","migrate","up","--dir=/pb/pb_data","--migrationsDir="+migrations,
                "--hooksDir="+remote+"/nohooks"])
        actual = {r["id"]: r for r in snapshot()}
        for item in batch:
            row = actual[item["row"]["id"]]
            require(row["photo"] not in ("", "[]", None) and row["photoCredit"] == item["site"]
                    and row["photoSourceUrl"] == item["row"]["sourceUrl"], "cover not attached")
    finally:
        run(PB+["rm","-f",remote+"/covers.json"]+[remote+"/"+name for name in files])


def scan(root, cpu, batch_limit):
    inputs, output, state = root/"input", root/"output", WORK/"state"
    inputs.mkdir()
    output.mkdir()
    state.mkdir(exist_ok=True)
    for path in [output, state]:
        os.chown(path, 1001, 1001)
    # 只读取达到阈值的聚合词。容器重启、文件不存在或损坏不阻断采集。
    try:
        payload = run(WEB+["const fs=require('fs'),p='/tmp/lemo-kit-demand.json';"
                           "if(fs.existsSync(p)&&fs.statSync(p).size<65536)process.stdout.write(fs.readFileSync(p))"], timeout=5)
        rows = json.loads(payload or b"[]")
        alerts = [r for r in rows if isinstance(r.get("term"), str) and len(r["term"]) <= 36
                  and isinstance(r.get("hits"), int) and r["hits"] >= 3
                  and isinstance(r.get("last"), int) and time.time()*1000-86400000 < r["last"] <= time.time()*1000][:100]
    except (ValueError, TypeError, AttributeError, subprocess.SubprocessError):
        alerts = []
    atomic(WORK/"demand.json", encode(alerts))
    atomic(inputs/"demand.json", encode(alerts), True)
    records = snapshot()
    atomic(inputs/"kits.json", encode(records), True)
    try:
        gaps, tasks = recovery.plan(records, recovery.gallery(ROOT, PUBLIC), recovery.read(WORK/"missing.json"),
                                    recovery.read(WORK/"cover-approvals.json"), alerts, batch_limit, time.time())
        atomic(WORK/"missing.json", encode(gaps))
        atomic(inputs/"cover-tasks.json", encode(tasks), True)
    except Exception:
        cover_error()
        tasks = None
    atomic(inputs/"hashes", (WORK/"hashes").read_bytes(), True)
    inputs.chmod(0o755)
    image = run(["docker", "inspect", "lemo-web-1", "--format", "{{.Image}}"]).decode().strip()
    args = ["docker", "run", "--rm", "--pull=never", "--name=lemo-cycle", "--read-only",
            "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777", "--env", "SQLITE_TMPDIR=/tmp",
            "--user=1001:1001", "--cap-drop=ALL", "--security-opt=no-new-privileges",
            "--cpus="+cpu, "--cpu-shares=128", "--env", f"LEMO_BATCH_LIMIT={batch_limit}", "--memory=256m", "--pids-limit=64",
            "-v", f"{inputs}:/input:ro", "-v", f"{output}:/output", "-v", f"{state}:/state",
            "-v", f"{ROOT}/scripts:/app/scripts:ro", "-v", f"{ROOT}/src/lib:/app/src/lib:ro",
            image, "node", "--expose-gc", "--max-old-space-size=96", "--experimental-strip-types", "/app/scripts/catalog-cycle.mjs"]
    summary = json.loads(guarded_scan(args, inputs))
    if summary.get("coverError"):
        cover_error()
    elif tasks is not None:
        try:
            finish_covers(output, tasks, gaps, len(records))
        except Deferred:
            raise
        except Exception:
            cover_error()
    print(json.dumps(summary, ensure_ascii=False), flush=True)
    atomic(WORK/"last-scan.json", encode(summary))
    coverage = output/"coverage.json"
    if coverage.is_file() and not coverage.is_symlink() and coverage.stat().st_size < 5000000:
        atomic(WORK/"coverage.json", coverage.read_bytes())
    path = output/"batch.json"
    require(not path.is_symlink() and path.stat().st_size < 500000, "invalid batch")
    return json.loads(path.read_bytes())


def stage(root, rows):
    require(0 < len(rows) <= 8, "batch size")
    upload = root/"upload"
    upload.mkdir()
    checks, covers = {}, {}
    for row in rows:
        kit = row["kit"]
        page, uid = kit["sourceUrl"], kit["id"]
        require(uid == "auto"+digest((kit["brand"]+":"+page).encode())[:11], "identity mismatch")
        official = re.fullmatch(
            r"https://(?:www\.nukematrix\.com/(?:products/(?:cyber-forest|senlindexiatian|chufeng)|limited)/\d+"
            r"|cn\.moshowtoys\.com/yjzproduct/[a-f0-9]{8}|www\.mdhtoy\.com/(?:MNP|MNQ|MNQQ|MNM|MNZ)/\d+"
            r"|www\.cangtoys\.com/products/\w+|www\.sina\.cn/news/detail/\d{16})\.html", page)
        require((official or re.fullmatch(r"https://[a-z0-9.-]+/products/[-\w]+", page)) and
                row["evidence"] == "page" and row["proof"] and row["info"]["series"] and
                kit["productType"] in ("拼装", "成品") and kit["grade"] == "other" and
                (2 if official else 4) <= len(kit["name"]) <= 100 and uid not in covers, "invalid kit")
        if page.startswith("https://www.sina.cn/"):
            accounts = json.loads((ROOT/"src/lib/weiboAccounts.json").read_bytes())
            brand, author = accounts[row["uid"]]
            require(kit["brand"] == brand and row["site"] == "微博 · "+author and all(
                re.fullmatch(r"https://wx[1-4]\.sinaimg\.cn/large/[a-zA-Z0-9]+\.jpg", photo["url"])
                for photo in row["photos"]), "invalid social source")
        photos = row["photos"]
        require(2 <= len(photos) <= 3, "gallery size")
        folder = root/"output"/digest(page.encode())
        require(not folder.is_symlink(), "invalid directory")
        for photo in photos:
            stem = uid+"-"+digest((photo["sha"]+photo["thumb"]).encode())[:20]
            require(re.fullmatch(stem+r"\.(jpg|png|webp)", photo["file"]) and
                    max(photo["width"], photo["height"]) >= 900 and
                    min(photo["width"], photo["height"]) >= 400, "invalid photo")
            for name, sha in [(photo["file"], photo["sha"]), (stem+"-thumb.webp", photo["thumb"])]:
                path = folder/name
                require(path.is_file() and not path.is_symlink() and path.stat().st_size <= 16000000, "invalid file")
                data = path.read_bytes()
                require(digest(data) == sha and name not in checks, "file digest")
                (upload/name).write_bytes(data)
                checks[name] = sha
        covers[uid] = dict(name=kit["name"], brand=kit["brand"], productNo=kit.get("productNo",""), page=page,
                           site=row["site"], file=photos[0]["file"], info=row["info"],
                           gallery=[p["file"] for p in photos[1:]])
    return checks, covers


def push(upload, checks):
    # Credentials are piped directly into a separate rclone process.
    env = run(WEB + ["""
      const e=process.env;
      if(e.OSS_MODS_BUCKET!=="lemo-mods-hb2" || !e.OSS_MODS_AK || !e.OSS_MODS_SK || !e.OSS_MODS_INTERNAL_ENDPOINT)process.exit(2);
      for(const [key,value] of Object.entries({TYPE:"s3",PROVIDER:"Alibaba",ACCESS_KEY_ID:e.OSS_MODS_AK,
        SECRET_ACCESS_KEY:e.OSS_MODS_SK,ENDPOINT:e.OSS_MODS_INTERNAL_ENDPOINT,REGION:"cn-beijing",
        NO_CHECK_BUCKET:"true",ACL:"private"}))console.log("RCLONE_CONFIG_KITS_"+key+"="+value);
    """])
    run(["docker", "run", "--rm", "--pull=never", "--env-file", "/dev/stdin", "--memory=128m", "--cpus=.15", "--cpu-shares=128",
         "-v", f"{upload}:/data:ro", "rclone/rclone:1.76.0", "copy", "/data",
         "kits:lemo-mods-hb2/mod-parts/kit-covers", "--config", "/dev/null", "--immutable",
         "--no-traverse", "--transfers", "1", "--bwlimit", "2M", "--retries", "2", "--size-only"], env, 240)
    check("cdn")
    run(WEB + ["""
      const crypto=require("crypto"),e=process.env;
      const files=Object.entries(JSON.parse(require("fs").readFileSync(0,"utf8")));
      async function check(){
        while(files.length){
          const [name,hash]=files.pop(),path="/mod-parts/kit-covers/"+name,ts=Math.floor(Date.now()/1000);
          const sig=crypto.createHash("md5").update(path+"-"+ts+"-0-0-"+e.CDN_MODS_AUTH_KEY).digest("hex");
          const r=await fetch(e.CDN_MODS_BASE+path+"?auth_key="+ts+"-0-0-"+sig,{redirect:"error",signal:AbortSignal.timeout(30000)});
          if(!r.ok||!r.headers.get("content-type")?.startsWith("image/")||
             crypto.createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex")!==hash)throw Error();
        }
      }
      check().catch(()=>process.exit(2));
    """], encode(checks), 240)


def expose(covers, checks):
    pointer = PUBLIC/"live.sha256"
    current = {}
    if pointer.exists():
        old = pointer.read_text().strip()
        require(re.fullmatch("[a-f0-9]{64}", old), "invalid gallery pointer")
        data = (PUBLIC/f"live-{old}.json").read_bytes()
        require(digest(data) == old, "invalid previous gallery")
        current = json.loads(data)
    for uid, row in covers.items():
        require(current.setdefault(uid, row) == row, "gallery conflict")
    raw = encode(current)
    version = digest(raw)
    atomic(PUBLIC/f"live-{version}.json", raw, True)
    atomic(pointer, version.encode(), True)
    run(WEB + ["""
      (async()=>{
        for(const name of JSON.parse(require("fs").readFileSync(0,"utf8"))){
          const r=await fetch("http://127.0.0.1:3000/api/kit-covers/"+name,{redirect:"manual",signal:AbortSignal.timeout(8000)});
          if(r.status!==302||!r.headers.get("location")?.includes("/mod-parts/kit-covers/"+name+"?auth_key="))process.exit(2);
        }
      })().catch(()=>process.exit(2));
    """], encode(list(checks)))
    for path in sorted(PUBLIC.glob("live-*.json"), key=lambda p:p.stat().st_mtime, reverse=True)[4:]:
        if path.name != f"live-{version}.json":
            path.unlink()


def commit(root, kits):
    payload = encode(kits)
    batch = digest(payload)
    remote = "/tmp/lemo-cycle"
    migrations = remote+"/"+batch
    atomic(root/"kits.json", payload)
    run(PB+["mkdir", "-p", migrations])
    for path, dest in [(root/"kits.json", remote+"/batch.json"),
                       (OPS/"insert.js", migrations+"/1810000000_live_"+batch+".js")]:
        run(["docker","compose","cp",str(path),"pocketbase:"+dest])
    run(PB+["/pb/pocketbase","migrate","up","--dir=/pb/pb_data","--migrationsDir="+migrations,
            "--hooksDir="+remote+"/nohooks"])
    actual = {r["id"]:r for r in snapshot()}
    require(all(all(actual[k["id"]][key] == k[key] for key in ("name","brand","sourceUrl")) for k in kits),
            "missing inserted row")
    return batch


def record(pending, rows):
    hashes = set((WORK/"hashes").read_text().split())
    for row in rows:
        for photo in row["photos"]:
            hashes.update([photo["sha"], photo["thumb"]])
    atomic(WORK/"hashes", ("\n".join(sorted(hashes))+"\n").encode())
    pending.replace(pending.with_suffix(".json"))


def daily(receipts):
    # 只计已提交且仍在正式库中的型号，按北京时间统计，重复回执按 ID 合并。
    start = (int(time.time())+28800)//86400*86400-28800
    known = {r["id"]:r["sourceUrl"] for r in snapshot()}
    confirmed = {}
    for path in receipts.glob("*.json"):
        if not start <= path.stat().st_mtime < start+86400:
            continue
        for row in json.loads(path.read_bytes()):
            kit = row["kit"]
            if known.get(kit["id"]) == kit["sourceUrl"]:
                confirmed[kit["id"]] = kit["brand"]
    brands = {}
    for brand in confirmed.values():
        brands[brand] = brands.get(brand, 0)+1
    atomic(WORK/"daily.json", encode(dict(date=time.strftime("%Y-%m-%d", time.gmtime(start+28800)),
                                        inserted=len(confirmed), brands=brands)))


def main():
    os.umask(0o077)
    stats = check("start")
    cpu, batch_limit = limits(stats, time.gmtime(time.time()+28800).tm_hour)
    healthy("start")
    report(dict(status="running", stats=stats, cpu=cpu, batchLimit=batch_limit))
    # Reconcile completed commits even if the previous client lost its connection.
    receipts = WORK/"receipts"
    receipts.mkdir(exist_ok=True)
    for pending in receipts.glob("*.pending"):
        rows = json.loads(pending.read_bytes())
        known = {k["id"]:k["sourceUrl"] for k in snapshot()}
        if all(known.get(r["kit"]["id"]) == r["kit"]["sourceUrl"] for r in rows):
            record(pending, rows)
    with tempfile.TemporaryDirectory(dir=WORK) as folder:
        root = Path(folder)
        rows = scan(root, cpu, batch_limit)
        if not rows:
            daily(receipts)
            return
        require(len(rows) <= batch_limit, "batch limit")
        check("upload")
        checks, covers = stage(root, rows)
        push(root/"upload", checks)
        check("publish")
        healthy("publish")
        pending = receipts/(digest(encode(rows))+".pending")
        atomic(pending, encode(rows))
        expose(covers, checks)
        batch = commit(root, [r["kit"] for r in rows])
        record(pending, rows)
        daily(receipts)
        print(json.dumps(dict(batch=batch, inserted=len(rows), objects=len(checks), at=int(time.time()))))


def healthy(phase):
    states = run(["docker", "inspect", "--format", "{{.State.Health.Status}}",
                  "lemo-web-1", "lemo-pocketbase-1"]).split()
    if states != [b"healthy", b"healthy"]:
        raise Deferred(phase, "app_unhealthy", {})


def report(event):
    event["at"] = int(time.time())
    print(json.dumps(event), flush=True)
    atomic(WORK/"load.json", encode(event))


def cycle():
    try:
        main()
    except Deferred as pause:
        report(pause.event)
        return
    except Exception:
        report(dict(status="failed"))
        raise
    report(dict(status="completed"))


if __name__ == "__main__":
    cycle()
