"""Markdown 清洗：去脚本、去注释、去隐藏文本、去零宽字符。只当数据，不执行。"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from . import text as text_utils

SCRIPT_BLOCK = re.compile(r"<script\b[^>]*>.*?</script\s*>", re.IGNORECASE | re.DOTALL)
STYLE_BLOCK = re.compile(r"<style\b[^>]*>.*?</style\s*>", re.IGNORECASE | re.DOTALL)
HTML_COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
ANY_TAG = re.compile(r"</?[a-zA-Z][^>]*>")
HIDDEN_ATTR = re.compile(
    r"<[^>]*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|aria-hidden\s*=\s*\"true\")[^>]*>",
    re.IGNORECASE,
)
# 隐藏元素的**内容**也要整块丢掉；只删标签会把指令文字留在正文里。
HIDDEN_BLOCK = re.compile(
    r"<([a-zA-Z][\w-]*)\b[^>]*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|aria-hidden\s*=\s*\"true\")[^>]*>.*?</\1\s*>",
    re.IGNORECASE | re.DOTALL,
)
ZERO_WIDTH_CHARS = "\u200b\u200c\u200d\u200e\u200f\ufeff"


class UnsafeDocumentError(ValueError):
    """文档含无法安全入库的形态（如 NUL 字节）。"""


@dataclass
class CleanResult:
    text: str
    removed: dict[str, int] = field(default_factory=dict)

    @property
    def hidden_removed(self) -> int:
        return sum(self.removed.values())


def clean_markdown(raw: str) -> CleanResult:
    if "\x00" in raw:
        raise UnsafeDocumentError("文档含 NUL 字节")

    removed: dict[str, int] = {}

    def strip(pattern: re.Pattern[str], source: str, key: str) -> str:
        found = len(pattern.findall(source))
        if found:
            removed[key] = removed.get(key, 0) + found
        return pattern.sub(" ", source)

    body = raw.lstrip("\ufeff")
    body = strip(SCRIPT_BLOCK, body, "script")
    body = strip(STYLE_BLOCK, body, "style")
    body = strip(HTML_COMMENT, body, "comment")
    body = strip(HIDDEN_BLOCK, body, "hidden_block")
    body = strip(HIDDEN_ATTR, body, "hidden_element")
    body = strip(ANY_TAG, body, "tag")

    zero_width = sum(body.count(ch) for ch in ZERO_WIDTH_CHARS)
    if zero_width:
        removed["zero_width"] = zero_width
    body = text_utils.normalize_document(body)

    # 归一化后仍可能残留不可见分隔符，统一再清一遍。
    body = body.replace("\u00ad", "")
    return CleanResult(text=body.strip(), removed=removed)
