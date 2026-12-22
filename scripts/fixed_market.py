"""固定规格行情。只使用运营核实的免费公开商品页、授权报价文件。"""
import json
from http.client import HTTPException
import os
import re
import sqlite3
import time
import urllib.request
from contextlib import closing
from html.parser import HTMLParser
from statistics import median
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

AGENT = "LemoMarket"
SCHEMA = """
CREATE TABLE IF NOT EXISTS observations (
    kit TEXT, shop TEXT, item TEXT, sku TEXT, url TEXT, observed INTEGER,
    title TEXT, cents INTEGER, origin TEXT,
    PRIMARY KEY(kit, shop, item, sku, observed)
);
CREATE TABLE IF NOT EXISTS attempts (
    kit TEXT, shop TEXT, sku TEXT, checked INTEGER, result TEXT
);
"""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(url):
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.build_opener(NoRedirect).open(request, timeout=12) as response:
        data = response.read(3_000_001)
        if response.status != 200 or len(data) > 3_000_000:
            raise ValueError("页面不可用")
        return data.decode(response.headers.get_content_charset() or "utf-8")


class Products(HTMLParser):
    def __init__(self):
        super().__init__()
        self.products = []
        self.active = False

    def handle_starttag(self, tag, attrs):
        self.active = tag == "script" and dict(attrs).get("type") == "application/ld+json"

    def handle_endtag(self, tag):
        if tag == "script":
            self.active = False

    def handle_data(self, data):
        if self.active:
            self.visit(json.loads(data))

    def visit(self, node):
        if isinstance(node, list):
            for child in node:
                self.visit(child)
        elif isinstance(node, dict):
            if node.get("@type") == "Product":
                self.products.append(node)
            self.visit(node.get("@graph"))


def parse(page, source):
    parser = Products()
    parser.feed(page)
    matched = [p for p in parser.products if str(p.get("sku", "")) == source["sku"]]
    if len(matched) != 1:
        raise ValueError("规格不明确")
    product = matched[0]
    offer = product["offers"]
    if isinstance(offer, list) and len(offer) == 1:
        offer = offer[0]
    if not isinstance(offer, dict) or offer.get("@type") != "Offer":
        raise ValueError("混售或区间价")
    seller = offer.get("seller", {})
    if not isinstance(seller, dict) or seller.get("name") != source["seller"]:
        raise ValueError("店铺不符")
    if (offer.get("priceCurrency") != "CNY" or
            offer.get("availability") not in ("https://schema.org/InStock", "http://schema.org/InStock", "InStock") or
            offer.get("itemCondition", "NewCondition").split("/")[-1] != "NewCondition" or
            offer.get("eligibleCustomerType") or offer.get("validForMemberTier")):
        raise ValueError("非人民币普通现货")
    return {"title": product["name"], "price": str(offer["price"])}


def fetch(source, robots):
    url = source["url"]
    host = urlsplit(url).netloc
    if host not in robots:
        rules = RobotFileParser()
        rules.parse(download("https://" + host + "/robots.txt").splitlines())
        robots[host] = rules
    if not robots[host].can_fetch(AGENT, url):
        raise ValueError("禁止采集")
    time.sleep(max(2, robots[host].crawl_delay(AGENT) or 0))
    return parse(download(url), source)


def sources(root, plan):
    by_kit = {m["kit"]: m for m in plan}
    result = {}
    seen = set()
    shops = set()
    for row in json.loads((root / "fixed.json").read_text(encoding="utf8")):
        if not all(isinstance(row[k], str) and row[k].strip() for k in
                   ("kit", "shop", "seller", "item", "sku", "url")):
            raise ValueError("固定商品字段不完整")
        url = urlsplit(row["url"])
        key = (row["kit"], row["shop"], row["item"], row["sku"])
        identity = (url.hostname, row["item"], row["sku"])
        if (row["kit"] not in by_kit or identity in seen or key[:2] in shops or
                url.scheme != "https" or not url.hostname or url.username is not None or
                row.get("mode") not in ("page", "file")):
            raise ValueError("型号、来源或固定规格有误，每款每店只能绑定一次")
        seen.add(identity)
        shops.add(key[:2])
        result[key] = (row, by_kit[row["kit"]])
    if not result:
        raise ValueError("固定清单为空")
    return result


def save(db, source, model, quote, observed, origin, judge):
    if type(observed) is not int or not 0 < observed <= int(time.time()):
        raise ValueError("时间不正确")
    if not isinstance(quote["title"], str) or not re.fullmatch(r"[0-9]{1,6}(\.[0-9]{1,2})?", str(quote["price"])):
        raise ValueError("标题或金额异常")
    cents = judge(model, {**quote, "price": str(quote["price"])})
    if type(cents) is not int:
        raise ValueError(cents)
    values = tuple(source[k] for k in ("kit", "shop", "item", "sku", "url"))
    db.execute("INSERT OR IGNORE INTO observations VALUES(?,?,?,?,?,?,?,?,?)",
               (*values, observed, quote["title"], cents, origin))
    stored = db.execute("""SELECT cents FROM observations WHERE kit=? AND shop=? AND item=?
                           AND sku=? AND observed=?""", (*values[:4], observed)).fetchone()
    if stored != (cents,):
        raise ValueError("同一观测时间存在冲突报价")


def backfill(db, path, registry, judge):
    with db, path.open(encoding="utf-8-sig") as stream:
        for line in stream:
            row = json.loads(line)
            key = tuple(row[k] for k in ("kit", "shop", "item", "sku"))
            source, model = registry[key]
            if row["kind"] != "stock" or row["currency"] != "CNY" or row["url"] != source["url"]:
                raise ValueError("仅接受同链接人民币整盒现货")
            save(db, source, model, row, row["observed"], "file", judge)


def summarize(db, kit):
    # 每店每日仅用最后一次有效观测。保留样本不足日，缺报不沿用。
    days = {}
    for observed, shop, item, sku, cents in db.execute(
            "SELECT observed, shop, item, sku, cents FROM observations WHERE kit=? ORDER BY observed", (kit,)):
        hour = (observed // 3600 + 8) // 24 * 24 - 8
        days.setdefault(hour, {})[shop] = (item, sku, cents)
    result = []
    for hour, shops in days.items():
        prior = days.get(hour - 24, {})
        comparable = (shops.keys() == prior.keys() and
                      all(v[:2] == prior[k][:2] for k, v in shops.items()))
        prices = [v[2] for v in shops.values()]
        result.append({"hour": hour, "count": len(shops), "comparable": comparable,
                       "cents": int(median(prices) + .5) if len(shops) >= 3 else 0})
    return result


def run(root, directory, plan, judge, history=None):
    registry = sources(root, plan)
    with closing(sqlite3.connect(root / "market.sqlite3")) as db:
        db.executescript(SCHEMA)
        feed = history or root / "stock.jsonl"
        if history or feed.exists():
            backfill(db, feed, registry, judge)
        if not history and not feed.exists() and any(s["mode"] == "file" for s, _ in registry.values()):
            print("缺少当日报价文件", flush=True)
        robots = {}
        failures = 0
        missing = 0
        for source, model in registry.values():
            if history or source["mode"] != "page":
                continue
            try:
                quote = fetch(source, robots)
                save(db, source, model, quote, int(time.time()), "page", judge)
                status = "正常"
            except (ValueError, KeyError, TypeError, AttributeError, OSError, HTTPException, LookupError) as exc:
                db.rollback()
                failures += 1
                status = str(exc) if type(exc) is ValueError else type(exc).__name__
            with db:
                db.execute("INSERT INTO attempts VALUES(?,?,?,?,?)",
                           (source["kit"], source["shop"], source["sku"], int(time.time()), status[:100]))
        for kit in sorted({k[0] for k in registry}):
            days = summarize(db, kit)
            if not history and (not days or days[-1]["hour"] != (int(time.time() // 3600)+8)//24*24-8):
                missing += 1
            target = directory / ("market-" + kit + ".json")
            tmp = target.with_suffix(".tmp")
            tmp.write_text(json.dumps({"kit": kit, "days": days}), encoding="utf8")
            os.chmod(tmp, 0o644)
            tmp.replace(target)
        print("固定商品", len(registry), "页面失败", failures, "今日无报价型号", missing, flush=True)
        if failures or missing:
            raise RuntimeError("已发布有效观测，请复核 attempts 表")
