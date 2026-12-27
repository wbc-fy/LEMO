"""分层查价与平台参考行情。无凭据，独立于固定店铺报价。"""
import argparse
import calendar
import json
import os
from pathlib import Path
import re
import runpy
import sqlite3
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from statistics import median

dq = runpy.run_path(str(Path(__file__).with_name("daily_quotes.py")))
read, write, day = dq["read"], dq["write"], dq["day"]
TZ = timezone(timedelta(hours=8))
ID = re.compile("[a-z0-9]{15}")
SKIP = re.compile("定制|对比|适用|适配|专用|脸雕|代做|补色|部分|维修|单款可选|改套|预售|非正品|混售|适合|散卖|说明书|配件|替换|台座|专属|赠品|挂件|盒损|福利品|散装")


# 仅消费查价白名单。搜索别名可帮助发现商品，但不参与型号认定、历史绑定或行情输出。
EDITION = ("brand", "name", "productNo", "version", "grade", "scale", "productType")
QUOTE_FIELDS = {"kit", "name", "brand", "code", "version", "grade", "scale", "productType"}


def editions(index):
    if not isinstance(index, list) or not index:
        raise ValueError("查价目录为空或格式无效")
    result = {}
    for row in index:
        if not isinstance(row, dict) or row.keys() != QUOTE_FIELDS | {"terms"}:
            raise ValueError("查价目录字段不匹配，请从型号主档重建")
        if any(not isinstance(row[k], str) or re.search(r"://|www\.", row[k], re.I) for k in QUOTE_FIELDS):
            raise ValueError("查价目录含无效字段")
        key = row["kit"]
        terms = row["terms"]
        if not ID.fullmatch(key) or key in result or not row["name"].strip():
            raise ValueError("型号编号重复或档案无效")
        if not isinstance(terms, list) or len(terms) > 2 or not all(
                isinstance(word, str) and re.fullmatch(r"[\w ·☆-]{2,32}", word) for word in terms):
            raise ValueError("查价线索无效")
        result[key] = {k: row["code" if k == "productNo" else k] for k in EDITION}
    return result


def bind_editions(db, catalog):
    # 既有账本按原 kits.id 延续。首次记录当前版别，后续冲突只暂停该编号，不重写原有日线。
    bound = dict(db.execute("select kit,edition from kit_editions"))
    active = {}
    new = []
    for key, edition in catalog.items():
        if key in bound and json.loads(bound[key]) == edition:
            active[key] = edition
            continue
        if key in bound and db.execute("""
                select 1 from days where kit=? union all select 1 from samples where kit=?
                union all select 1 from review where kit=? limit 1""", (key, key, key)).fetchone():
            continue
        # 从未留下样本或日线的型号允许直接更正规格。
        new.append((key, json.dumps(edition, ensure_ascii=False)))
        active[key] = edition
    with db:
        db.executemany("""insert into kit_editions(kit,edition) values(?,?)
                          on conflict(kit) do update set edition=excluded.edition""", new)
    return active


def model(row):
    name, brand = (row[k].strip() for k in ("name", "brand"))
    if len(dq["normalized"](name)) < 4 or not brand or "|" in name+brand:
        return None
    # 标签只用于发现。保留完整型号及品牌作为硬性验收条件。
    code = row["code"] or ""
    term = code if re.fullmatch(r"[A-Za-z]{1,5}-?\d{3,7}[A-Za-z]?", code) else name[:58]
    if not re.search("[一-龥]", term) and row["terms"]:
        term += " " + row["terms"][0][:10]
    required = [brand, name]
    version = row.get("version", "").strip()
    if version:
        if "|" in version or not dq["normalized"](version):
            return None
        required.append(version)
    item = dict(kit=row["kit"], name=name if version in name else name+" "+version,
                version=version, keyword=brand+" "+term, require=required, low=25, high=30000)
    if row["grade"] in ("HG", "RG", "PG", "MG", "MGEX") and row["scale"]:
        item.update(grade=row["grade"], scale=row["scale"])
    return item


def replay_plan(plan, active):
    # 日采清单有自己的同款条件。历史回放还要核对现行版别，不能给旧报价换新标签。
    result = []
    for item in plan:
        current = active.get(item["kit"])
        if not current or any(item[key] != current[key] for key in
                              ("grade", "scale", "version", "productNo") if item.get(key)):
            continue
        version = current["version"].strip()
        if version and ("|" in version or not dq["normalized"](version)):
            continue
        required = list(item["require"])
        if version and version not in required:
            required.append(version)
        result.append({**item, "require": required})
    return result


def due(hour, last, tier):
    if last is None:
        return True
    if tier != "月":
        return hour-last >= (24 if tier == "日" else 168)
    old = datetime.fromtimestamp(last*3600, TZ)
    yr, mon = old.year + int(old.month == 12), old.month % 12 + 1
    return hour*3600 >= old.replace(year=yr, month=mon, day=min(
        old.day, calendar.monthrange(yr, mon)[1])).timestamp()


def queue(index, plan, tiers, seen, hour):
    pinned = {m["kit"] for m in plan}
    pending = []
    for row in index:
        key = row["kit"]
        if key in pinned or not ID.fullmatch(key):
            continue
        tier = tiers.get(key, "月")
        last = seen.get(key)
        if due(hour, last, tier) and (item := model(row)):
            pending.append((tier, last or 0, key, item))
    # 初次铺底也为月更队列留位置。
    groups = defaultdict(list)
    for tier, _, _, item in sorted(pending):
        groups[tier].append(item)
    result = groups["日"][:5] + groups["周"][:8] + groups["月"][:7]
    return (result + groups["日"][5:] + groups["周"][8:] + groups["月"][7:])[:20]


def validate(item, sample):
    if sample.get("keyword") != item["keyword"] or sample.get("error"):
        return []
    values = []
    for offer in sample.get("offers", []):
        title = offer["title"]
        if offer["platform"] not in dq["PLATFORMS"] or SKIP.search(title):
            continue
        if any((word in title.upper()) != (word in item["name"].upper())
               for word in ("透明", "电镀", "豪华", "特典", "限定", "镀膜", "金属色", "套装", "战损")):
            continue
        amount = dq["judge"](item, offer)
        if type(amount) is int and 2500 <= amount <= 3000000:
            values.append((offer["platform"], dq["normalized"](title), amount))
    return values


def ingest(db, hour, items, samples):
    owners = defaultdict(set)
    hits = {}
    for item in items:
        k = item["kit"]
        hits[k] = validate(item, samples.get(k, {}))
        for _, title, _ in hits[k]:
            owners[title].add(k)
    for k, quotes in hits.items():
        platforms = defaultdict(set)
        for channel, title, cents in quotes:
            if len(owners[title]) == 1:
                platforms[channel].add((title, cents))
        prices = [next(iter(v))[1] for v in platforms.values() if len(v) == 1]
        if not prices:
            continue
        amount = int(median(prices)+.5)
        previous = db.execute("select cents from days where kit=? and hour<? order by hour desc limit 1",
                              (k, hour)).fetchone()
        if max(prices)*100 > min(prices)*130 or (
                previous and abs(previous[0]-amount)*100 >= previous[0]*15):
            db.execute("insert or ignore into review values(?,?,?,?)",
                       (k, hour, amount, "平台差异或变动过大"))
            continue
        db.execute("insert or ignore into days values(?,?,?,?)", (k, hour, amount, len(prices)))


def publish(db, directory, active):
    grouped = defaultdict(list)
    for kit, hour, cents, count in db.execute("select * from days order by hour"):
        if kit in active and ID.fullmatch(kit):
            grouped[kit].append(dict(hour=hour, cents=cents, count=count, comparable=False))
    for kit, days in grouped.items():
        path = directory / ("reference-"+kit+".json")
        payload = dict(kit=kit, edition=active[kit], days=days)
        try:
            previous = read(path)
        except (FileNotFoundError, ValueError):
            previous = None
        if previous != payload:
            tmp = path.with_suffix(".pending")
            write(tmp, payload)
            tmp.chmod(0o644)
            tmp.replace(path)
    return len(grouped)


def quiet():
    net = Path("/sys/class/net/eth0/statistics")
    def counters():
        return [int((net / (key+"_bytes")).read_text()) for key in ("tx", "rx")]
    try:
        before = counters()
        time.sleep(2)
        after = counters()
        memory = int(re.search(r"MemAvailable:\s+(\d+)", Path("/proc/meminfo").read_text())[1])
        return (memory >= 500*1024 and os.getloadavg()[0] < 1.2 and
                max(b-a for a, b in zip(before, after)) < 300000 and
                os.statvfs(".").f_bavail*os.statvfs(".").f_frsize > 4*1024**3)
    except (OSError, TypeError, ValueError):
        return False


def process(root, directory, index, offline):
    catalog = editions(index)
    plan = dq["load_plan"](root)
    db = sqlite3.connect(root/"reference.sqlite3")
    try:
        process_catalog(db, root, directory, index, catalog, plan, offline)
    finally:
        db.close()


def process_catalog(db, root, directory, index, catalog, plan, offline):
    now = day()
    db.executescript("""
        create table if not exists kit_editions(kit text primary key,edition text not null);
        create table if not exists days(kit text,hour integer,cents integer,n integer,primary key(kit,hour));
        create table if not exists review(kit text,hour integer,cents integer,reason text,primary key(kit,hour));
        create table if not exists attempts(kit text,hour integer,result text,primary key(kit,hour));
        create table if not exists samples(kit text,hour integer,data text,primary key(kit,hour));
        create table if not exists cooldown(until integer);
    """)
    active = bind_editions(db, catalog)
    replay = replay_plan(plan, active)
    for path in sorted(root.glob("samples-*.json")):
        if not (m := re.fullmatch(r"samples-(\d+)\.json", path.name)):
            continue
        hour = int(m[1])
        if 0 < hour <= now and (hour+8)%24 == 0:
            data = {k:v for k,v in read(path).items() if hour*3600 <= v["at"] < (hour+24)*3600}
            with db:
                ingest(db, hour, replay, data)
    seen = dict(db.execute("select kit,max(hour) from attempts group by kit"))
    tiers = read(root/"tiers.json") if (root/"tiers.json").exists() else {}
    unique = defaultdict(set)
    for row in index:
        unique[(row["brand"], dq["normalized"](row["name"]))].add(row["kit"])
    eligible = [row for row in index if row["kit"] in active and
                len(unique[(row["brand"], dq["normalized"](row["name"]))]) == 1]
    jobs = queue(eligible, plan, tiers, seen, now)
    count = errors = 0
    for item in jobs:
        if offline or day() != now or db.execute("select 1 from cooldown where until>?", (time.time(),)).fetchone():
            break
        if not quiet() or day() != now:
            break
        key = item["kit"]
        with db:
            db.execute("insert into attempts values(?,?,?)", (key, now, "已占位"))
        count += 1
        try:
            sample = dict(keyword=item["keyword"], offers=dq["search"](item["keyword"], 390000))
            with db:
                db.execute("insert into samples values(?,?,?)", (key, now, json.dumps(sample, ensure_ascii=False)))
                if day() == now:
                    ingest(db, now, [item], {key:sample})
            status = "已查"
            errors = 0
        except (OSError, ValueError, RuntimeError, AttributeError) as e:
            status = str(getattr(e, "code", None) or type(e).__name__)
            errors += 1
            if errors >= 3 or isinstance(e, RuntimeError) or status in ("401","403","429"):
                with db:
                    db.execute("insert into cooldown values(?)", (int(time.time())+21600,))
        with db:
            db.execute("update attempts set result=? where kit=? and hour=?", (status, key, now))
        time.sleep(12)
    with db:
        db.execute("delete from samples where hour<?", (now-24*30,))
    print(dict(index=len(index), queued=len(jobs), tried=count, published=publish(db, directory, active),
               edition_conflicts=len(catalog)-len(active),
               review=db.execute("select count(*) from review").fetchone()[0]), flush=True)


if __name__ == "__main__":
    import fcntl
    args = argparse.ArgumentParser()
    args.add_argument("root", type=Path)
    args.add_argument("directory", type=Path)
    args.add_argument("index", type=Path)
    args.add_argument("--offline", action="store_true")
    a = args.parse_args()
    os.umask(0o077)
    with (a.root/"daily.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        process(a.root, a.directory, read(a.index), a.offline)
