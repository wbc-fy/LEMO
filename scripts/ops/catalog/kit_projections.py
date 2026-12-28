"""从同一份公开型号档案生成检索词和查价目录，两个产物分别校验。"""
import hashlib
import json
from pathlib import Path
import re

from tag_rules import LEXICON


# 这五项也用于已有搜索账本的查重，不能随投影字段变化。
IDENTITY = ("brand", "name", "sourceUrl", "productNo", "version")
RULES = hashlib.sha256(Path(__file__).with_name("tag_rules.py").read_bytes() + LEXICON.read_bytes()).hexdigest()
GROUPS = ("aliases", "styles", "gear")


def validate_catalog(rows):
    if not isinstance(rows, list) or not rows:
        raise ValueError("型号目录为空或不是数组")
    ids = set()
    for row in rows:
        key = row.get("id") if isinstance(row, dict) else None
        if not isinstance(key, str) or not re.fullmatch("[a-z0-9]{15}", key) or key in ids:
            raise ValueError("型号 ID 无效或重复")
        if not isinstance(row.get("name"), str) or not row["name"].strip():
            raise ValueError("型号名称无效")
        ids.add(key)


def identity(row):
    return {key: row.get(key) or "" for key in IDENTITY}


def search_record(row, groups):
    # 仅将公开的三组短词写入搜索索引。修订覆盖本地分类输入和结果，损坏时可离线重建。
    terms = {key: groups[key] for key in GROUPS}
    edition = identity(row)
    fields = (RULES, edition, row["title"], row.get("intro"), row.get("englishName"), row["note"], terms)
    revision = hashlib.sha256(json.dumps(fields, sort_keys=True).encode()).hexdigest()[:20]
    return {**edition, **terms, "revision": revision}


def current_search(rows, payload):
    if not isinstance(payload, dict) or payload.get("version") != "search-v1":
        return False
    records = payload.get("rows")
    if not isinstance(records, dict) or len(records) != len(rows):
        return False
    for row in rows:
        record = records.get(row["id"])
        if not isinstance(record, dict) or not all(isinstance(record.get(key), list) for key in GROUPS):
            return False
        if record != search_record(row, record):
            return False
    return True


def quote_index(rows, records):
    # 型号与版本信息始终来自主档。别名仅作发现线索，不带来源链接或原始证据。
    result = []
    for row in rows:
        kit = row["id"]
        item = {"kit": kit, "code": row.get("productNo") or ""}
        for key in ("name", "brand", "grade", "scale", "version", "productType"):
            item[key] = row.get(key) or ""
        if any(not isinstance(value, str) or re.search(r"://|www\.", value, re.I) for value in item.values()):
            raise ValueError("查价字段必须为不含网址的文字")
        item["terms"] = [word for word in records[kit]["aliases"] if isinstance(word, str)
                         and word == word.strip() and re.fullmatch(r"[\w ·☆-]{2,32}", word)][:2]
        result.append(item)
    return result
