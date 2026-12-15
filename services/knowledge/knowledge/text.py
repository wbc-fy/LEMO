"""中文与型号归一化、分词（bigram）与查询词元。唯一实现，测试与检索共用。"""

from __future__ import annotations

import re
import unicodedata

ZERO_WIDTH = dict.fromkeys(map(ord, "\u200b\u200c\u200d\u200e\u200f\ufeff"))
CONTROL = {c: None for c in range(0x00, 0x20) if chr(c) not in "\n\t"}
# 型号里常见的分隔符：1/144、RG-19、MG·EX 归一后都变成"连在一起的字符"。
MODEL_SEPARATORS = re.compile(r"[\s/\-_.·•、，,。:：;；|()（）\[\]【】]+")
LATIN_OR_NUMBER = re.compile(r"[a-z0-9]+")
CJK_RUN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+")
# docs/models 的日文名需要单独成词；docs/help 的冻结分词不认识假名，故只在新命名空间
# 的查询侧使用本规则，不改动冻结的 tokenize/FTS 口径。
KANA_RUN = re.compile(r"[\u3040-\u30ff\u31f0-\u31ff]+")
# 型号等价：RG-19 / RG_19 / RG/19 / RG·19 与 RG19 视为同一 token。
# 只认"字母 + 分隔符 + 数字"，不把空格连起来（"MG 3 次" 不生成 mg3）。
MODEL_COMPOUND = re.compile(r"([a-z]{1,6})[-_/·]([0-9]{1,4})")
# 单字停用词：只收高频虚词，避免"的/和/吗"把覆盖率撑满。
CJK_STOP_SINGLE = frozenset("的了和与是在有能可会要我就你都也还吗呢吧啊呀么什怎哪这那个些为把被从对")


def normalize(text: str) -> str:
    """NFKC（全半角）+ 小写 + 去零宽/控制字符 + 折叠空白。用于查询与单行文本。"""
    out = unicodedata.normalize("NFKC", text or "")
    out = out.translate(ZERO_WIDTH).translate(CONTROL)
    out = out.lower()
    out = re.sub(r"\s+", " ", out)
    return out.strip()


def normalize_document(text: str) -> str:
    """保留换行的归一化：切片依赖标题层级，不能把整篇压成一行。"""
    out = unicodedata.normalize("NFKC", text or "")
    out = out.translate(ZERO_WIDTH).translate(CONTROL)
    out = out.lower()
    out = re.sub(r"[ \t]+", " ", out)
    out = re.sub(r"\n{3,}", "\n\n", out)
    lines = [line.strip() for line in out.split("\n")]
    return "\n".join(lines).strip()


def compact(text: str) -> str:
    """去掉所有分隔符，用于型号/夹带空格的等价判断。"""
    return MODEL_SEPARATORS.sub("", normalize(text))


def tokenize(text: str) -> list[str]:
    """拉丁词/数字整词 + 型号复合词等价 + 中文 2-gram（单字有效则保留单字）。"""
    norm = normalize(text)
    tokens: list[str] = []

    # 先补型号等价 token：RG-19 同时产生 rg19，避免"库里写横杠、用户不带横杠"漏检。
    for match in MODEL_COMPOUND.finditer(norm):
        tokens.append(f"{match.group(1)}{match.group(2)}")

    for match in LATIN_OR_NUMBER.finditer(norm):
        tokens.append(match.group(0))

    for match in CJK_RUN.finditer(norm):
        run = match.group(0)
        if len(run) == 1:
            if run not in CJK_STOP_SINGLE:
                tokens.append(run)
            continue
        for i in range(len(run) - 1):
            bigram = run[i : i + 2]
            if bigram[0] in CJK_STOP_SINGLE and bigram[1] in CJK_STOP_SINGLE:
                continue
            tokens.append(bigram)

    seen: set[str] = set()
    ordered: list[str] = []
    for token in tokens:
        if token not in seen:
            seen.add(token)
            ordered.append(token)
    return ordered


def query_terms(query: str) -> list[str]:
    return tokenize(query)


def models_query_terms(query: str) -> list[str]:
    """docs/models 专用查询分词：在冻结分词基础上补假名 bigram。

    只用于**查询**；索引侧仍用冻结的 `tokenize`，因此 docs/help 的 token/FTS
    口径与索引版本完全不变。纯日文查询靠该函数拿到非空词元，再走向量召回。
    """
    ordered = tokenize(query)
    seen = set(ordered)
    for match in KANA_RUN.finditer(normalize(query)):
        run = match.group(0)
        candidates = [run] if len(run) == 1 else [run[index : index + 2] for index in range(len(run) - 1)]
        for token in candidates:
            if token not in seen:
                seen.add(token)
                ordered.append(token)
    return ordered


def contains_kana(text: str) -> bool:
    return bool(KANA_RUN.search(normalize(text)))


def fts_tokens(text: str) -> str:
    """FTS5 存储的 token 串（bigram 之间用空格分隔）。"""
    return " ".join(tokenize(text))


def normalize_query(query: str) -> str:
    return re.sub(r"\s+", " ", normalize(query)).strip()


# ---- P1-B 债务 2：证据预算按 tokenizer 计数（无模型时用保守启发式） ----
HAM = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
WORD = re.compile(r"[a-z0-9]+")


def count_tokens(text: str) -> int:
    """保守 token 估算：CJK 一字≈1 token，拉丁/数字按词≈1 token，其余符号计 1。

    有真实 tokenizer 时（OnnxEmbedder 的 tokenizer.json）用模型计数替换这里；
    预算逻辑只依赖这个函数，换实现不改调用方。
    """
    norm = normalize(text)
    cjk = len(HAM.findall(norm))
    words = len(WORD.findall(norm))
    symbols = len(re.findall(r"[^\sa-z0-9\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]", norm))
    return cjk + words + symbols


def truncate_tokens(text: str, limit: int) -> str:
    if limit <= 0:
        return ""
    if count_tokens(text) <= limit:
        return text
    # 逐字符退让（中文≈1 token/字），避免把词切半。
    low, high = 0, len(text)
    while low < high:
        mid = (low + high + 1) // 2
        if count_tokens(text[:mid]) <= limit:
            low = mid
        else:
            high = mid - 1
    return text[:low]
