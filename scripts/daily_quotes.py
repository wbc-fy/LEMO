"""乐模每日采样。独立采集机执行，审核清单和明细只保存在私有目录。"""
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.request
import unicodedata
from decimal import Decimal, InvalidOperation

PLATFORMS = ("pinduoduo", "taobao", "jd")
API = "https://op.squirrel2.cn/api/v1/compare"


def day():
    return (int(time.time() // 3600) + 8) // 24 * 24 - 8


def write(path, data):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False), encoding="utf8")
    temp.replace(path)


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def load_plan(root):
    plan = read(root / "plan.json")
    if not 0 < len(plan) <= 100 or len({m["kit"] for m in plan}) != len(plan):
        raise ValueError("清单过长、为空或包含重复型号")
    for m in plan:
        if not re.fullmatch("[a-z0-9]{15}", m["kit"]) or not m["keyword"].strip():
            raise ValueError("无效的型号或关键词")
    for m in plan:
        if not m.get("require") or not (0 < m["low"] < m["high"] <= 999999):
            raise ValueError("缺少同款规则或合理区间")
        if any(not normalized(w) for g in m["require"] for w in g.split("|")):
            raise ValueError("空匹配词")
    return plan


def search(keyword, limit=390000):
    request = urllib.request.Request(API, data=json.dumps({"keyword": keyword}).encode(),
                                     headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=40) as response:
        body = response.read(limit+1)
        if len(body) > limit:
            raise RuntimeError("超过单次响应上限")
        data = json.loads(body)
    if data.get("keyword", keyword) != keyword or not data.get("success") or not isinstance(data.get("comparison"), list):
        raise RuntimeError("接口拒绝或格式异常，停止本轮")
    return [{"platform": v.get("platform_code"), "title": v["goods_name"],
             "price": str(v.get("price"))}
            for v in data["comparison"] if v.get("platform_code") in PLATFORMS
            and isinstance(v.get("goods_name"), str) and len(v["goods_name"]) <= 320]


def capture(root, plan, hour):
    path = root / ("samples-%d.json" % hour)
    samples = read(path) if path.exists() else {}
    errors = 0
    for m in plan:
        key = m["kit"]
        if key in samples:
            continue
        delay = max((v["at"] for v in samples.values()), default=0) + 12 - time.time()
        if delay > 0:
            time.sleep(delay)
        if day() != hour:
            break
        # 先占用当天该型号的查询，断电或超时后不重复消耗额度。
        row = samples[key] = {"at": time.time(), "keyword": m["keyword"], "offers": []}
        write(path, samples)
        try:
            row["offers"] = search(m["keyword"])
            errors = 0
        except (OSError, ValueError, RuntimeError, AttributeError) as exc:
            row["error"] = str(getattr(exc, "code", None) or type(exc).__name__)
            errors += 1
            if isinstance(exc, RuntimeError) or row["error"] in ("401", "403", "429"):
                errors = 3
        write(path, samples)
        print(len(samples), key, len(row["offers"]), row.get("error", ""), flush=True)
        if errors >= 3:
            break
    return samples


# 不把定金、替代品、混售的起步价和拆封品写入全新整盒价格。
BLOCK = re.compile(
    "成品脸|专用脸|脸部套|表情包|胸部盖板|非万代|预[订定售购约付]|先行|订金|定金|尾款|补款|补差|意向金|拍下改价|代[拼工组]|素组|成品代|"
    "水[贴帖]|贴纸|改件|改造|改装|补件|零件|配件|扩展包|特效件|武器包|支架|地台|展示盒|"
    "保护盒|空盒|外盒|说明书|图纸|头雕|散件|仅售|单卖|单出|头部|手型|配套工具|改件包|拼装服务|拆售|代做|空箱|模型盒|灯组|灯效|骨架件|展示架|格纳库|散货|无盒|补邮|首款|特典单卖|预付款|单独|拆卖|不含本体|替换|衣服|服装|"
    "二手|中古|拆封|已拆|拆摆|瑕疵|残缺|翻模|祖国版|国产|高仿|盗版|精致版|仿制|复刻版|"
    "多款|多种|任选|可选|随机|盲盒|全套|福袋|拼单|租赁|抽奖|抽选|代拍|代购费|改色|"
    "优惠券|券链接|满减券|运费|定制|黑白图|发货期|[3-9][0-9]天内发货|[1-9][0-9]{2,}天内发货"
)
VARIANTS = ("透明", "机透", "电镀", "特别版", "特殊配色", "限定色", "涂装版", "初音",
            "彩透", "重涂", "全弹发射", "钛金", "限定版", "联名", "金属色", "会场限定")


def normalized(title):
    return re.sub(r"[\s·・\-_./]", "", unicodedata.normalize("NFKC", title).upper())


def contains_term(title, term):
    # 版本号保留小数点和数字边界，不能把 X20A、20.0 当成 2.0。
    token = unicodedata.normalize("NFKC", term).upper()
    if re.search(r"\d\.\d", token):
        pattern = r"\s*".join(re.escape(part) for part in re.findall(r"\d+|[^\s\d]", token))
        return re.search(r"(?<!\d)" + pattern + r"(?!\d)", title) is not None
    return bool(normalized(term)) and normalized(term) in normalized(title)


def matches(title, groups):
    return all(any(contains_term(title, w) for w in g.split("|")) for g in groups)


def judge(model, offer):
    raw = unicodedata.normalize("NFKC", offer["title"]).upper()
    title = normalized(raw)
    check = title.replace("全新未拆封", "全新").replace("未拆封", "")
    check = check.replace("万代拼装", "万代模型")
    # 仅放行哪吒整盒的特定套件描述，独立地台、补件和代拼仍走原拦截。
    if ("摩动核" in title and "MNPXH04" in title and "哪吒" in title and
            "拼装" in title and "六臂合金骨架莲花地台多武器模型" in title):
        check = check.replace("六臂合金骨架莲花地台多武器模型", "六臂合金骨架多武器模型", 1)
    if BLOCK.search(check) or re.search(r"\d+元起|低至|最低仅", title):
        return "非整盒现货或混售"
    if any(word in title and word not in model["name"] for word in VARIANTS):
        return "其他版本"
    if not matches(raw, model["require"]):
        return "型号未确认"
    if any(contains_term(raw, word) for word in model.get("exclude", [])):
        return "冲突型号"
    if "grade" in model:
        # HGUC、HGCE 等仍按 HG 处理，MGEX 不与 MG 互认。
        # 保留英文词边界，避免 Freedom Gundam 和 Noir Gundam 拼接出 MG、RG。
        tokens = re.sub(r"PG[ -]*UNLEA[ -]*SHED", "PGU", raw)
        tokens = re.sub(r"RGM[- ]?(?=[0-9])", "吉姆编号", tokens)
        grades = set()
        for run in re.findall(r"(?<![A-Z])(?:MGEX|MGSD|PGU|MG|HG|RG|PG)+", tokens):
            grades.update(re.findall("MGEX|MGSD|PGU|MG|HG|RG|PG", run))
        if grades != {model["grade"]}:
            return "等级混售或错款"
        scales = re.findall(r"1\s*[/∶:]\s*(60|100|144)(?!\d)", raw)
        if any("1/" + size != model["scale"] for size in scales):
            return "比例不符"
    if "figma" in model:
        numbers = set(re.findall(r"(?<!\d)(\d{3})(?!\d)", title))
        # 仅白名单允许缺号，仍要求品牌、作品、角色和版本；错号不能降级匹配。
        fallback = model.get("without_number")
        if not numbers and fallback and matches(raw, fallback):
            if not re.search("MAXFACTORY|GSC|GOODSMILE", title) or re.search(r"\d", title):
                return "无编号且厂商或款式不明确"
        elif numbers != {model["figma"]}:
            return "编号未确认或多款"
        if ("DX" in title or "豪华版" in title) and re.search("普通版|标准版|通常版", title):
            return "版本混售"
        if ("DX" in title or "豪华版" in title) != ("DX" in model["name"]):
            return "版本不符"
    try:
        price = Decimal(offer["price"])
        if not price.is_finite() or not model["low"] <= price <= model["high"]:
            return "超出核价区间"
        cents = price * 100
        if cents != int(cents):
            return "金额精度异常"
    except (InvalidOperation, ValueError, TypeError):
        return "金额异常"
    return int(cents)


def select(plan, samples):
    candidates = {}
    owners = {}
    for m in plan:
        row = samples.get(m["kit"], {})
        if row.get("keyword") != m["keyword"]:
            continue
        for offer in row["offers"]:
            platform = offer["platform"]
            amount = judge(m, offer)
            if type(amount) is not int or platform not in PLATFORMS:
                continue
            title = normalized(offer["title"])
            owners.setdefault(title, set()).add(m["kit"])
            key = (m["kit"], platform, title)
            candidates[key] = min(amount, candidates.get(key, amount))
    # 同一标题能通过多个型号规则时，无法判断价格属于哪一个选项。
    best = {}
    for (kit, platform, title), amount in candidates.items():
        if len(owners[title]) == 1:
            key = (kit, platform)
            best[key] = min(amount, best.get(key, amount))
    return [{"kit": k, "platform": p, "cents": v} for (k, p), v in sorted(best.items())]


def publish(directory, hour, offers):
    if day() != hour:
        raise RuntimeError("采样跨日，不写入")
    if not offers:
        raise RuntimeError("没有有效报价，保留原数据")
    # 只新建已存在的导入协议文件，永不覆盖同日其他采集任务。
    path = directory / ("all-%d.json" % hour)
    payload = {"hour": hour, "offers": offers}
    if path.exists() and read(path) == payload:
        return
    tmp = path.with_suffix(".pending")
    try:
        write(tmp, payload)
        tmp.chmod(0o644)
        os.link(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def publish_hot_kits(directory, plan):
    # 与报价独立发布，缺报不影响入选。短清单试采不覆盖正式名单。
    if len(plan) != 100:
        return
    path = directory / "hot-kits.json"
    pending = path.with_suffix(".pending")
    write(pending, [model["kit"] for model in plan])
    pending.chmod(0o644)
    pending.replace(path)


def main():
    import argparse
    import runpy
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("directory", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--history", type=Path)
    mode.add_argument("--ids-only", action="store_true")
    args = parser.parse_args()
    root, directory = args.root, args.directory
    os.umask(0o077)
    with (root / "daily.lock").open("a") as lock:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        hour = day()
        plan = load_plan(root)
        publish_hot_kits(directory, plan)
        if args.ids_only:
            if len(plan) != 100:
                raise SystemExit("热门趋势需完整的 100 款名单")
            return
        if args.history or (root / "fixed.json").exists():
            # -I 隔离模式不修改模块搜索路径，只从脚本同目录加载。
            fixed = runpy.run_path(str(Path(__file__).with_name("fixed_market.py")))
            fixed["run"](root, directory, plan, judge, args.history)
            return
        samples = capture(root, plan, hour)
        offers = select(plan, samples)
        print("日期小时", hour, "查询", len(samples), "有效款", len({v["kit"] for v in offers}),
              "有效平台报价", len(offers), flush=True)
        publish(directory, hour, offers)
        for path in root.glob("samples-*.json"):
            if path.stat().st_mtime < time.time() - 30 * 86400:
                path.unlink()
        if len(samples) < len(plan) or any(v.get("error") for v in samples.values()):
            raise RuntimeError("部分查询失败，已发布有效样本")


if __name__ == "__main__":
    main()
