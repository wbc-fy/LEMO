"""逐版本回填与增量搜索。用法见同目录 README。"""
from collections import Counter
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import time

from tag_rules import LEXICON, classify
from notes import DB, LIB, SYNC, TARGET, load, publish, same

WORK = SYNC / "continuous"
OUTPUT = SYNC / "public-covers/kit-search-tags.json"
IDENTITY = ("brand", "name", "sourceUrl", "productNo", "version")
SCRIPT = Path(__file__).with_name("tag-search.mjs")


def identity(row):
    return {k: row.get(k) or "" for k in IDENTITY}


def fingerprint(row):
    return hashlib.sha256(json.dumps(identity(row), sort_keys=True).encode()).hexdigest()


def snapshot(path):
    if path:
        return load(path)
    with sqlite3.connect(DB, uri=True, timeout=5) as db:
        db.row_factory = sqlite3.Row
        return [dict(r) for r in db.execute(
            "SELECT id,brand,name,sourceUrl,productNo,version,grade,scale,aliases,englishName,jan,intro,productType "
            "FROM kits WHERE sourceUrl != '' ORDER BY created DESC,id")]


def prepare(rows, live):
    fixed = load(LIB / "kitCatalogNotes.json")
    products = load(LIB / "kitProductNotes.json")
    names = load(LIB / "kitNames.json")
    for row in rows:
        entry = fixed.get(row["id"], {})
        if entry.get("name") != row["name"] or entry.get("brand") != row["brand"] or (
                entry.get("sourceUrl") and entry["sourceUrl"] != row["sourceUrl"]):
            entry = {}
        other = live.get(row["id"], {})
        if not same(row, other):
            other = {}
        note = entry or other or products.get(row["brand"] + "/" + row["name"], {})
        row["title"] = names.get(row["name"]) or other.get("title") or row["name"]
        row["note"] = note
        row["key"] = fingerprint(row)


def priority(row):
    title = row["title"].split(" · ")[0]
    # 中文系列、比例、版本和通用品类不能证明角色名已翻译。
    core = re.sub(r"限定|特别|再版|涂装|配色|拼装|可动|机甲少女|女神装置|六角机牙|手办|模型|版|系列|成品|粘土人|黏土人", "", title)
    core = re.sub(r"\b(?:figma|ARTFX|LIMITED|VINTAGE|METAL|BUILD|ROBOT|SPIRITS|S\.H\.Figuarts|POP UP PARADE|MODEROID|PLAMATEA|SCALE|FIGURE|FIGURIZM|STYLE|GUNDAM|UNIVERSE|Model Kit|GIRL|Edition|Qposket|Ver|Tomica|GRANDE|Creative|OSHI WORKS)\b", "", core, flags=re.I)
    score = 12 if len(re.findall("[一-龥]", core)) < 2 else 0
    if re.search("[a-zA-Z]{4,}|[ァ-ン]{3,}", core):
        score += 5 + min(3, len(re.findall("[a-zA-Z]{4,}", core)))
    if row["productType"] == "拼装":
        score += 2
    if re.search(r"机娘|女神装置|机甲少女|30MS|MEGAMI|FRAME ARMS GIRL|30 MINUTES SISTERS", title + row["name"], re.I):
        score += 4
    if not row["note"].get("text"):
        score += 8
    return score


def query(row):
    title = row["title"].split(" · ")[0]
    zh = " ".join(re.findall("[一-龥]{2,}", title)) if title != row["name"] else ""
    parts = [row["brand"], row.get("productNo"), row["name"], row.get("version"), zh]
    return " ".join(dict.fromkeys(s.strip() for s in parts if s)).strip()[:190] + " 模型 中文名 俗称 风格 武器装备"


def search(queries, host=None):
    # 只把 JSON 字符串作为数据嵌入，禁止将目录内容拼入 shell。
    encoded = json.dumps(queries, ensure_ascii=True)
    script = SCRIPT.read_text("utf8") + "\nawait run(" + encoded + ");\n"
    args = ["docker", "exec", "-i", "lemo-web-1", "node", "--input-type=module"]
    if host:
        if not re.fullmatch(r"[\w.]+@[\w.-]+", host):
            raise ValueError("SSH 目标无效")
        args = ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
                "-o", "ConnectTimeout=10", host] + args
    result = subprocess.run(args, input=script.encode(), stdout=subprocess.PIPE, check=True,
                            timeout=105, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    return json.loads(result.stdout)


def ledger(path):
    db = sqlite3.connect(path, timeout=10)
    db.execute("CREATE TABLE IF NOT EXISTS calls (key TEXT PRIMARY KEY, at INTEGER, status TEXT, data TEXT)")
    return db


def reserve(db, rows, cap, limit):
    # 每次按 0.005 元预留，响应丢失或中断仍占额度，重跑不重复调用。
    with db:
        db.execute("BEGIN IMMEDIATE")
        remaining = min(limit, cap - db.execute("SELECT count(*) FROM calls").fetchone()[0])
        selected = []
        for row in rows:
            if len(selected) >= remaining:
                break
            if db.execute("INSERT OR IGNORE INTO calls VALUES (?,?,'reserved','[]')",
                          (row["key"], int(time.time()))).rowcount:
                selected.append(row)
    return selected


def enrich(db, rows, cap, limit, host=None):
    if not 0 <= cap <= 1000 or limit < 0:
        raise ValueError("累计限额为 0 至 1000 次")
    queue = sorted(rows, key=priority, reverse=True)
    while limit:
        batch = reserve(db, queue, cap, min(24, limit))
        if not batch:
            break
        answers = search([query(r) for r in batch], host)
        with db:
            for row, answer in zip(batch, answers):
                db.execute("UPDATE calls SET status=?,data=? WHERE key=?",
                           (str(answer["status"]), json.dumps(answer.get("hits", [])), row["key"]))
        print(dict(db.execute("SELECT status,count(*) FROM calls GROUP BY status")), flush=True)
        limit -= len(batch)
        if len(answers) != len(batch) or not any(a["status"] in ("ok", "empty") for a in answers):
            break
        if any(a["status"] in (401, 402, 403, 429) for a in answers):
            break


RULES = hashlib.sha256(Path(__file__).with_name("tag_rules.py").read_bytes() + LEXICON.read_bytes()).hexdigest()


def revision(row):
    fields = (RULES, row["title"], row.get("intro"), row.get("englishName"), row["note"])
    return hashlib.sha256(json.dumps(fields, sort_keys=True).encode()).hexdigest()[:20]


def materialize(db, rows, target=OUTPUT, work=WORK):
    if not rows or len(set(r["id"] for r in rows)) != len(rows):
        raise ValueError("目录为空或 ID 重复")
    records, evidence, review = {}, {}, []
    totals = Counter()
    for row in rows:
        result = db.execute("SELECT status,data FROM calls WHERE key=?", (row["key"],)).fetchone()
        status, data = result or ("local", "[]")
        groups, web = classify(row, json.loads(data))
        key = row["id"]
        records[key] = {**identity(row), **groups}
        # 目录身份不变但简介或词表有修订时可免费重算。
        records[key]["revision"] = revision(row)
        totals["rows"] += 1
        totals[status] += 1
        totals["titleWithChinese"] += bool(re.search("[一-龥]", row["title"].replace("版", "")))
        totals["webSupport"] += bool(web)
        for group, values in groups.items():
            totals[group] += bool(values)
        if web:
            evidence[key] = web
        review.append(dict(id=key, name=row["name"], title=row["title"], brand=row["brand"],
                           url=row["sourceUrl"], status=status, **groups))
    payload = {"version": "search-v1", "rows": records}
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists() or load(target) != payload:
        publish(target, payload)
    # 仅发布公开型号与检索线索。采价用户不持有数据库权限。
    queue = [{"kit": r["id"], "name": r["name"], "brand": r["brand"],
              "grade": r.get("grade", ""), "scale": r.get("scale", ""),
              "code": r.get("productNo", ""), "terms": records[r["id"]]["aliases"][:2]}
             for r in rows]
    publish(target.with_name("quote-index.json"), queue)
    # 摘要和证据只留在私有目录。public-covers 仅含短检索词与版本标识。
    for name, obj in [("tag-evidence", evidence), ("tag-report", totals), ("tag-review", review)]:
        (work / (name + ".json")).write_text(json.dumps(obj, ensure_ascii=False), "utf8")
    return dict(totals)


def night_window():
    return 3 <= time.gmtime(time.time()+8*3600).tm_hour < 6


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--rows", type=Path)
    p.add_argument("--automatic", action="store_true")
    p.add_argument("--live", type=Path, default=TARGET)
    p.add_argument("--ssh")
    p.add_argument("--cap", type=int, default=0)
    p.add_argument("--limit", type=int, default=8)
    p.add_argument("--approved-calls", type=int, default=0,
                   help="仅在用户明确同意本次付费后填写其批准的最高请求次数")
    args = p.parse_args()
    if args.automatic and (args.cap or args.approved_calls):
        p.error("定时任务只允许免费处理")
    if args.approved_calls < 0 or (args.cap and not 0 < args.limit <= args.approved_calls):
        p.error("需要本次用户明确授权的请求次数，累计预算不能代替同意")
    os.umask(0o077)
    if args.automatic and not night_window():
        return
    WORK.mkdir(parents=True, exist_ok=True)
    if args.automatic:
        from pressure import Deferred, check
        try:
            check("catalog-tags")
        except Deferred as pause:
            print(pause.event)
            return
    rows = snapshot(args.rows)
    prepare(rows, load(args.live) if args.live.exists() else {})
    db = ledger(WORK / "tag-search.sqlite")
    try:
        if args.automatic:
            previous = load(OUTPUT)["rows"] if OUTPUT.exists() else {}
            if OUTPUT.with_name("quote-index.json").exists() and len(previous) == len(rows) and all(
                    identity(r) == identity(previous.get(r["id"], {})) and
                    previous[r["id"]].get("revision") == revision(r) for r in rows):
                return
        elif args.cap:
            enrich(db, rows, args.cap, args.limit, args.ssh)
        print(materialize(db, rows))
    finally:
        db.close()


if __name__ == "__main__":
    main()
