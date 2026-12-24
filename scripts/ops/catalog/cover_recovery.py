"""全库盘点和存量补图。私有核验文件不挂载到采集容器。"""
from collections import Counter
import hashlib
import json
import re
import time

FIELDS = ("id", "name", "brand", "productNo", "jan", "productType", "grade", "scale",
          "version", "sourceUrl", "manualUrl", "englishName", "aliases")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def gallery(root, public):
    def pin(name):
        code = (root/"src/lib"/name).read_text(encoding="utf8")
        return re.search(r'Digest = "([a-f0-9]{64})"', code)[1]

    makers = pin("makerRelease.ts")
    files = [("catalog-gallery.json", pin("publicKitCovers.ts")), ("makers-"+makers+".json", makers)]
    if (public/"live.sha256").exists():
        live = (public/"live.sha256").read_text().strip()
        files.append(("live-"+live+".json", live))
    covers = {}
    for name, expected in reversed(files):
        if not re.fullmatch("[a-f0-9]{64}", expected):
            raise ValueError("图库指针异常")
        data = (public/name).read_bytes()
        if sha(data) != expected:
            raise ValueError("图库摘要异常")
        covers.update(json.loads(data))
    return covers


def read(path):
    return json.loads(path.read_bytes()) if path.exists() else {}


def identity(row):
    return {k: row[k] for k in FIELDS}


def plan(rows, covers, previous, approvals, alerts, limit, now):
    gaps, queue = {}, []
    owners = {(r["brand"], r["productNo"]): r["id"] for r in rows if r["productNo"]}
    for row in rows:
        uid = row["id"]
        if row["photo"] not in ("", "[]", None):
            continue
        if uid in covers and all(covers[uid].get(k) == row[k] for k in ("brand", "name", "productNo")):
            continue
        key = identity(row)
        old = previous.get(uid, {})
        entry = gaps[uid] = old if old.get("row") == key else {"row": key, "reason": "待检查"}
        if uid in covers or row["photoCredit"] or row["photoSourceUrl"]:
            entry["reason"] = "已有图源或身份冲突"
            continue
        if row["brand"] != "万代" or not re.fullmatch(
                r"https://(?:www\.bandaispirits\.co\.jp/products/search/detail\.php\?prd_id=\d{16}&grp_id=\d+"
                r"|manual\.bandai-hobby\.net/menus/detail/\d+)", row["sourceUrl"]):
            entry["reason"] = "缺少可核官方页"
            continue
        approval = approvals.get(uid, {})
        if not (approval.get("row") == key and approval.get("license") and approval.get("image") and
                approval.get("title") and owners.get((row["brand"], approval.get("sku")), uid) == uid and
                re.fullmatch("[a-f0-9]{64}", approval.get("sha", ""))):
            approval = {}
        checked = entry.get("checked", 0)
        if checked > now-86400 and entry.get("approved") == approval.get("sha"):
            continue
        hot = any(a["term"] in row["name"] or a["term"] in row["aliases"] for a in alerts)
        queue.append(((not approval, checked, not hot, "RX-78-2" not in row["name"], uid),
                      dict(row=key, approval={k: approval[k] for k in ("sha", "image", "title", "sku") if k in approval} if approval else None)))
    return gaps, [task for _, task in sorted(queue)[:limit]]


def summary(total, gaps, filled, status):
    return dict(total=total, missing=len(gaps), filled=filled, status=status, at=int(time.time()),
                reasons=dict(Counter(entry["reason"] for entry in gaps.values())))


def verified(task, result, current, covers, output, hashes):
    key, approval = task["row"], task["approval"]
    if not approval or not current or identity(current) != key or key["id"] in covers:
        return False
    if current["photo"] not in ("", "[]", None) or current["photoCredit"] or current["photoSourceUrl"]:
        return False
    if any(result.get(k) != approval.get(k) for k in ("sha", "title", "image", "sku")) or approval["sha"] in hashes:
        return False
    path = output/(approval["sha"]+".jpg")
    return (not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= 5242880
            and sha(path.read_bytes()) == approval["sha"])
