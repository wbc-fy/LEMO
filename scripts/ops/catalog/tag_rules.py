"""可追溯的中文检索词。没有证据的字段留空，描述出现装备不等于随盒附送。"""
from collections import defaultdict
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import urlsplit

LEXICON = Path(__file__).resolve().parents[3] / "src/lib/kitSearchTerms.json"
TERMS = json.loads(LEXICON.read_text("utf8"))
STYLES = {
    "动漫": r"动漫|漫画风|二次元|鬼灭之刃|幽游白书|火影忍者|海贼王|航海王|龙珠|七龙珠|进击的巨人|名侦探柯南|链锯人|电锯人|死神bleach|灌篮高手|排球少年|初音未来|美少女战士|咒术回战|宝可梦|圣斗士|间谍过家家|jojo的奇妙冒险|动画造型|动画风",
    "特摄": r"特摄|假面骑士|奥特曼|铠甲勇士|哥斯拉|恐龙战队|超级战队|怪兽之王|\b(?:ultraman|kamen rider|godzilla|power rangers)\b",
    "美漫": r"美漫|漫威漫画|dc漫画|漫威传奇|蜘蛛侠|蝙蝠侠|死侍|忍者神龟|金刚狼|美国队长|钢铁侠|复仇者联盟|\b(?:marvel|batman|spider-man)\b",
    "恐怖": r"恐怖风|惊悚|恐怖片|寂静岭|玩具熊的五夜后宫|生化危机|异形[：:]|猛鬼街",
    "赛车": r"赛车|竞速服|赛道版|赛车服|\brace car\b",
    "中式": r"旗袍|汉服|国风|中式|汉宫|唐装|唐风",
    "礼服": r"晚礼服|礼裙|婚纱|婚礼服|西装造型|燕尾服|\bwedding dress\b",
    "骑士": r"骑士甲|骑士风|板甲|西洋盔甲|骑士铠甲",
    "武士": r"武士风|武士铠甲|武者铠甲|武士造型",
    "战术": r"战术|战技装备|\btactical\b|タクティカル",
    "科幻": r"科幻|荷鲁斯之乱|超动骑兵|合金装备|机战|洛伊德|星球大战|环太平洋|新世纪福音战士|攻壳机动队|吉翁号|扎古|吉姆[ⅡⅢ]|未来风|赛博朋克|高达|机动战士|机甲|六角机牙|女神装置|变形金刚|星球大战|星际战士|战锤40|\b(?:sci[ -]?fi|gundam|30MM|30MS|mecha|hexa gear|frame arms|megami device|transformers|star wars|cyberpunk)\b|ガンダム",
    "机娘": r"机娘|机甲少女|女神装置|机甲美少女|武装神姬|\b(?:frame arms girl|megami device|30MS|30 minutes sisters|buster doll|puni☆mofu)\b",
    "军事": r"军事|军武|军服|迷彩|军装|特种部队|战术装备|\bmilitary\b",
    "写实": r"写实|真人比例|仿真|\brealistic\b",
    "奇幻": r"奇幻|魔幻|魔法师|精灵族|魔法少女|\bfantasy\b",
    "和风": r"和风|和服|浴衣|巫女服|\bkimono\b",
    "古风": r"古风|国风|汉服|古装|仙侠|武侠",
    "赛博朋克": r"赛博朋克|\bcyberpunk\b",
    "哥特": r"哥特|哥德风|\bgothic\b",
    "工业风": r"工业风|工业感|\bindustrial design\b",
    "蒸汽朋克": r"蒸汽朋克|\bsteampunk\b",
    "可爱": r"可爱|萌系|萌趣|软萌|\bkawaii\b",
    "Q版": r"Q版|黏土人|粘土人|大头短身|\b(?:nendoroid|chibi|super deformed)\b|ねんどろいど",
    "校园": r"校园|校服|学生制服|水手服|\bschool uniform\b",
    "运动": r"运动风|运动服|运动装|运动造型|球衣",
    "暗黑": r"暗黑风|黑暗风|暗黑系",
    "复古": r"复古|怀旧风|\bretro\b",
    "机甲": r"吉翁号|扎古|吉姆[ⅡⅢ]|机甲(?!少女|娘|美少女)|机动战士|高达|机动装甲|超级机器人|\b(?:gundam|mecha|mobile suit|30MM)\b|ガンダム",
}
GEAR = {
    "长剑": r"长剑|西洋剑|骑士剑|单手剑|\blongswords?\b",
    "战斧": r"战斧|巨斧|热能斧|斧头|\bbattle axe\b",
    "战锤": r"雷霆锤|动力锤|重锤|大锤|巨锤",
    "法杖": r"法杖|魔杖|魔法棒|魔法杖|\bmagic wand\b",
    "持枪": r"持枪|手持[^，。]{0,8}枪|握持[^，。]{0,8}枪",
    "狙击枪": r"狙击(?:步)?枪|反器材步枪|\bsniper rifles?\b|スナイパーライフル",
    "突击步枪": r"突击步枪|突击枪|\bassault rifles?\b",
    "步枪": r"步枪|\brifles?\b|ライフル",
    "光束步枪": r"光束步枪|\bbeam rifles?\b|ビームライフル",
    "机枪": r"机枪|\bmachine guns?\b|マシンガン",
    "手枪": r"手枪|手铳|\b(?:handguns?|pistols?)\b|ハンドガン",
    "冲锋枪": r"冲锋枪|\bsubmachine guns?\b",
    "霰弹枪": r"霰弹枪|散弹枪|\bshotguns?\b",
    "加特林": r"加特林|转管机枪|\bgatling\b",
    "匕首": r"匕首|短刀|\bdaggers?\b",
    "光束军刀": r"光束军刀|光束剑|\bbeam sabe[lr]s?\b|ビームサーベル",
    "双刀": r"双刀|双剑|\bdual swords\b",
    "巨剑": r"巨剑|大剑|\bgreatswords?\b",
    "武士刀": r"武士刀|日本刀|太刀|\bkatana\b",
    "长枪": r"长矛|骑枪|长枪(?!管)|\b(?:spears?|lances?)\b",
    "弓箭": r"弓箭|长弓|复合弓|\bbow and arrow",
    "盾牌": r"盾牌|护盾|武装盾|专用盾|光束盾|\bshields?\b|シールド",
    "浮游炮": r"浮游炮|浮游砲|龙骑兵系统|\bfunnels?\b|ファンネル",
    "火箭筒": r"火箭筒|火箭炮|\bbazookas?\b|バズーカ",
    "导弹": r"导弹|飞弹|\bmissiles?\b|ミサイル",
    "加农炮": r"加农炮|加农砲|\bcannons?\b|キャノン",
    "背包": r"背包|\bbackpacks?\b|バックパック",
    "飞行翼": r"飞行翼|推进翼|机械翼|背翼|飞翼背包",
    "推进器": r"推进器|推进喷口|\bthrusters?\b",
    "重装甲": r"重装甲|重型装甲|厚重装甲|\bheavy armou?r\b",
    "外骨骼": r"外骨骼|\bexoskeleton\b",
    "夜视仪": r"夜视仪|夜视镜|夜视装置|night vision goggles",
    "头盔": r"头盔|战盔|\bhelmets?\b",
}
PATTERNS = {k: re.compile(v, re.I) for k, v in {**STYLES, **GEAR}.items()}
NAMES = [(re.compile(("(?<![a-zA-Z0-9])" if k[0].isascii() and k[0].isalnum() else "") +
                     re.escape(k) + ("(?![a-zA-Z0-9])" if k[-1].isascii() and k[-1].isalnum() else ""),
                     re.I), values) for k, values in TERMS.items()]
NEGATIVE = re.compile(r"不含|不附|不包括|不提供|不带|未配|未含|另售|另购|仅供展示|需自备|无武装|不包含|不随|无(?:步枪|盾牌|背包)|"
                      r"別売|付属しません|not included|without|sold separately|not supplied|does not include", re.I)
TRAD = str.maketrans(dict(zip("戰術裝備槍機劍彈護軍頭盔遊飛燈發動實體風與鋼達號騎龍車雙長輕劃葉爾麗亞導彈鳥異種組屬輪備愛學園",
                             "战术装备枪机剑弹护军头盔游飞灯发动实体风与钢达号骑龙车双长轻划叶尔丽亚导弹鸟异种组属轮备爱学园")))


def normalize(text):
    return unicodedata.normalize("NFKC", text).translate(TRAD).lower()


def compact(text):
    return re.sub(r"[\W_]", "", normalize(text))


def traits(text):
    clauses = [p for p in re.split(r"[。；！？\n]|(?<=\.)\s+", normalize(text)) if not NEGATIVE.search(p)]
    content = "\n".join(clauses)
    return {k for k, pattern in PATTERNS.items() if pattern.search(content)}


def source_domain(url):
    try:
        parsed = urlsplit(url)
        host = parsed.hostname or ""
        if parsed.scheme != "https" or parsed.username or not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", host):
            return ""
        parts = host.split(".")
        return ".".join(parts[-3:] if parts[-2] in ("co", "com", "net", "org") else parts[-2:])
    except ValueError:
        return ""


def web_terms(row, hits):
    # 泛系列、相似款和聚合页不够。完整型号或精确品番命中，版本也须吻合。
    names = {compact(s) for s in (row["name"], row["title"].split(" · ")[0], row.get("englishName") or "")
             if len(compact(s)) >= 6}
    code = normalize(row.get("productNo") or "")
    version = compact(row.get("version") or "")
    support = defaultdict(dict)
    for hit in hits:
        domain = source_domain(hit["url"])
        if not domain:
            continue
        title = compact(hit["title"])
        text = normalize(hit["title"] + "。"+ hit["text"])
        match = any(name in title for name in names)
        # 同系列限定、配件、改色常完整包含原名，排除附加限定词。
        qualifiers = r"限定|配件包|水贴|再版|特装|雪崩|暴风版|透明版|豪华版|标准版|夜战版|deluxe|limited|avalanche|tempest|recolor|decal|optionparts|weaponset"
        if any(word not in compact(row["name"] + row["title"]) for word in re.findall(qualifiers, title)):
            continue
        if not match and len(code) >= 5 and re.search(r"\d", code):
            match = re.search(r"(?<!\w)" + re.escape(code) + r"(?!\w)", normalize(hit["title"]), re.ASCII)
        if not match or (version and version not in title):
            continue
        clues = traits(text)
        for alias in re.findall(r"(?:中文名|中文译名|译作|中译|俗称|绰号|外号|又称|昵称|别名)[为是：:\s「“【]*([一-龥]{2,8})(?=[」”】，,、。！\s]|$)", text):
            if not re.search(r"官方|购买|点击|网页|商品|模型|系列|玩家|手办|地址|价格|来源", alias):
                clues.add(alias)
        # 中外文同列的商品标题，例如「闪镰（Ray Falx）」。
        for label, foreign in re.findall(r"([一-龥]{2,10})\s*\(([a-zA-Z0-9 .-]{4,64})\)", normalize(hit["title"])):
            if compact(foreign) in names and not re.search("手办|模型|预售|现货|拼装|比例|限定", label):
                clues.add(label)
        for clue in clues:
            support[clue].setdefault(domain, hit["url"].split("?")[0])
    return {k: list(support[k].values())[:2] for k in sorted(support) if len(support[k]) >= 2}


def classify(row, hits):
    head = " ".join([row["name"], row["title"], row.get("englishName") or ""])
    note = row["note"]
    text = "。".join([head, row.get("intro") or "", note.get("text", ""), *note.get("keywords", [])])
    words = traits(text)
    if row["brand"] == "万代" and re.search(r"\b(?:HGUC|HGCE|HGAC|HGFC|HGBF)\b", head):
        words.update(["机甲", "科幻"])
    aliases = {term for pattern, values in NAMES if pattern.search(head) for term in values}
    web = web_terms(row, hits)
    words.update(web)
    aliases.update(set(web) - PATTERNS.keys())
    if words & {"步枪", "机枪", "手枪", "冲锋枪", "霰弹枪", "狙击枪", "突击步枪", "光束步枪"}:
        words.add("枪械")
    aliases = {a for a in aliases if normalize(a) not in normalize(head)}
    groups = {"aliases": sorted(aliases)[:24], "styles": sorted(words & STYLES.keys()),
              "gear": sorted(words & (GEAR.keys() | {"枪械"}))}
    return groups, web
