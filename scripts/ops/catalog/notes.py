"""增量中文资料。只读正式库，只在现有 public-covers 挂载中发布数据。"""
import argparse
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
import unicodedata
from urllib.parse import urlsplit

LIB = Path("src/lib")
SYNC = Path(".model-sync")
TARGET = SYNC / "public-covers/kit-notes.json"
DB = "file:/var/lib/docker/volumes/lemo_pb_data/_data/data.db?mode=ro"
CHINESE = re.compile("[一-龥]")
IDENTITY = ("name", "brand", "sourceUrl")
LIMIT = 16_000_000


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def same(row, entry):
    return all(row.get(key) == entry.get(key) for key in IDENTITY)


def normalized(text):
    return re.sub(r"[\W_]", "", unicodedata.normalize("NFKC", text).lower())


def clean(value, low, high):
    return (isinstance(value, str) and low <= len(value) <= high and value == value.strip()
            and not re.search(r"[<>\x00-\x1f\x7f]", value) and CHINESE.search(value.replace("版", "")))


def known(row, fixed, products):
    entry = fixed.get(row["id"])
    return (entry if entry and all(row[k] == entry[k] for k in ("brand", "name"))
            else products.get(row["brand"] + "/" + row["name"]))


# 只剥离不标识主体的词组，保留“狼”等单字角色名和“红色机”等专名。
LABELS = re.compile(
    r"高达基地|变形金刚|女神装置|机甲少女|可动人偶|包胶|比例|手办|模型|拼装|成品|雕像|机体|人偶"
    r"|特别配色|特殊配色|玩具配色|透明配色|金属配色|金属色|特殊涂层|特别涂装|特别版|限定|普通版"
    r"|豪华版|再版|重涂版|日版|美版|透明版|电镀版|套装|配色|版|金属拼装"
    r"|(?:特别|限定)?[红橙黄绿青蓝紫黑白灰粉棕银金]色(?!机)"
    r"|战士(?=\s+[A-Za-z])|系列|纪念版|会场限定|通常版"
)


def translated(title, brand=""):
    subject = unicodedata.normalize("NFKC", title).split(" · ")[0]
    if brand and CHINESE.search(brand):
        subject = subject.replace(brand, "")
    subject = LABELS.sub("", subject)
    return bool(CHINESE.search(subject) and not re.search("[ぁ-ヺｦ-ﾝ]", subject))


def needs_title(row, names, current=None):
    title = current["title"] if current else names.get(row["name"], row["name"])
    return not translated(title, row["brand"])


def gap(row, fixed, products, names, live):
    current = live.get(row["id"])
    if current and not same(row, current):
        current = None
    if needs_title(row, names, current):
        return "title"
    if row["sourceUrl"] and not (current or known(row, fixed, products) or CHINESE.search(row.get("intro") or "")):
        return "intro"


def pending(rows, fixed, products, live, names=None):
    names = names or {}
    intros = []
    for row in rows.values():
        missing = gap(row, fixed, products, names, live)
        if missing == "title":
            yield row
        elif missing == "intro":
            intros.append(row)
    yield from intros


def merge(rows, fixed, products, names, live, batch):
    if not isinstance(batch, list) or not 1 <= len(batch) <= 50:
        raise ValueError("每批 1 到 50 款")
    result = dict(live)
    texts = {normalized(r["text"]) for group in (fixed, products, live) for r in group.values()}
    texts.update(normalized(r["intro"]) for r in rows.values() if r.get("intro"))
    endings = {t[-28:] for t in texts if len(t) >= 28}
    titles = {names.get(r["name"], r["name"]): r["id"] for r in rows.values()}
    titles.update({v["title"]: k for k, v in live.items()})
    for item in batch:
        key = item["id"]
        row = rows[key]
        if not re.fullmatch("[a-z0-9]{15}", key) or not same(row, item):
            raise ValueError(f"{key} 档案已变更")
        if not gap(row, fixed, products, names, result):
            raise ValueError(f"{key} 已有资料")
        title, text, url = (item[k] for k in ("title", "text", "url"))
        if title != row["name"] and title.startswith(row["name"] + " · ") and CHINESE.search(row["name"]):
            raise ValueError(f"{key} 请保留中文原名")
        if not clean(title, 2, 180) or not translated(title, row["brand"]) or titles.get(title, key) != key:
            raise ValueError(f"{key} 译名缺失或重名")
        previous = result.get(key, {})
        current = previous if same(row, previous) else {}
        saved = current or known(row, fixed, products)
        if not clean(text, 25, 260) or len(CHINESE.findall(text)) < 15:
            raise ValueError(f"{key} 简介重复或无效")
        if (not saved or text != saved["text"]) and (normalized(text) in texts or normalized(text)[-28:] in endings):
            raise ValueError(f"{key} 简介重复或无效")
        source = urlsplit(url)
        if (not url.startswith("https://") or not source.hostname or source.username is not None
                or len(url) > 1500 or re.search(r"[\s\\<>]", url)):
            raise ValueError(f"{key} 来源无效")
        # 旧译名漏翻时只修标题，沿用同一商品已审校的正文、出处和检索词。
        if saved and saved.get("url"):
            text, url = saved["text"], saved["url"]
        result[key] = {**current, **{k: row[k] for k in IDENTITY}, "title": title, "text": text, "url": url}
        if "keywords" in item:
            words = item["keywords"]
            if (not isinstance(words, list) or len(words) > 16
                    or any(not clean(word, 2, 24) for word in words)):
                raise ValueError(f"{key} 中文检索词无效")
            result[key]["keywords"] = list(dict.fromkeys([*current.get("keywords", []), *words]))
            if len(result[key]["keywords"]) > 16:
                raise ValueError(f"{key} 合并后中文检索词过多")
        texts.add(normalized(text))
        if len(normalized(text)) >= 28:
            endings.add(normalized(text)[-28:])
        titles[title] = key
    return result


def publish(target, data):
    encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    if len(encoded) > LIMIT:
        raise ValueError("增量资料过大，需先归档")
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
        path = Path(tmp.name)
        try:
            tmp.write(encoded)
            tmp.flush()
            os.fsync(tmp.fileno())
            tmp.close()
            path.chmod(0o644)
            path.replace(target)
        finally:
            path.unlink(missing_ok=True)


def main():
    import fcntl
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["pending", "check", "apply"])
    args = parser.parse_args()
    os.umask(0o077)
    with (SYNC / "continuous/kit-notes.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        with sqlite3.connect(DB, uri=True, timeout=5) as db:
            db.row_factory = sqlite3.Row
            rows = {r["id"]: dict(r) for r in db.execute(
                "SELECT id,name,brand,sourceUrl,jan,productNo,productType,scale,version,intro "
                "FROM kits ORDER BY created,id")}
        fixed = load(LIB / "kitCatalogNotes.json")
        products = load(LIB / "kitProductNotes.json")
        names = load(LIB / "kitNames.json")
        live = load(TARGET) if TARGET.exists() else {}
        if args.action == "pending":
            print(json.dumps(list(pending(rows, fixed, products, live, names)), ensure_ascii=False))
            return
        batch = json.loads(sys.stdin.buffer.read(512_000))
        result = merge(rows, fixed, products, names, live, batch)
        if args.action == "apply":
            publish(TARGET, result)
        print(json.dumps({"action": args.action, "count": len(batch), "total": len(result)}))


if __name__ == "__main__":
    main()
