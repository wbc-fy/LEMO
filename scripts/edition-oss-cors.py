"""离线生成供复核的 OSS CORS XML。只读标准输入，不联网、不操作桶。"""
from copy import deepcopy
from sys import argv, stdin, stdout, stderr
from xml.etree import ElementTree as ET

CN = "https://lemo67.com"
HK = "https://lemo67.net"


def plan(raw, target):
    methods = {"photos": {"POST"}, "mods": {"POST", "GET"}}[target]
    if len(raw) > 65536 or "<!" in raw:
        raise ValueError()
    root = ET.fromstring(raw)
    if root.tag != "CORSConfiguration" or not root.findall("CORSRule"):
        raise ValueError()
    rules = root.findall("CORSRule")
    existing, domestic = set(), set()
    for rule in rules:
        origins = [node.text or "" for node in rule.findall("AllowedOrigin")]
        allowed = {node.text for node in rule.findall("AllowedMethod")}
        if any("*" in origin for origin in origins):
            raise ValueError()
        if CN in origins:
            domestic.update(allowed)
        if HK in origins:
            if not allowed <= methods:
                raise ValueError()
            existing.update(allowed)
    if not methods <= domestic:
        raise ValueError()
    # 一个桶可以把读取、表单上传和历史写入分成多条规则。沿用对应头部和缓存配置。
    missing = methods - existing
    for rule in rules:
        if CN not in [node.text for node in rule.findall("AllowedOrigin")]:
            continue
        selected = {node.text for node in rule.findall("AllowedMethod")} & missing
        if not selected:
            continue
        new = deepcopy(rule)
        for origin in new.findall("AllowedOrigin"):
            new.remove(origin)
        origin = ET.Element("AllowedOrigin")
        origin.text = HK
        new.insert(0, origin)
        for method in new.findall("AllowedMethod"):
            if method.text not in selected:
                new.remove(method)
        # 保持 ResponseVary 等桶级字段在规则列表之外的原顺序。
        root.insert(list(root).index(rules[-1]) + 1, new)
        missing -= selected
    if missing or len(root.findall("CORSRule")) > 10:
        raise ValueError()
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


if __name__ == "__main__":
    try:
        stdout.buffer.write(plan(stdin.buffer.read(65537).decode("utf-8-sig"), argv[1]))
    except (IndexError, KeyError, ValueError, ET.ParseError):
        print("无法生成候选配置。检查 photos/mods、原桶 XML、精确来源、权限与规则数量。", file=stderr)
        raise SystemExit(1)
