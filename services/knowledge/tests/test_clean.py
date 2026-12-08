"""清洗：脚本/注释/隐藏元素/零宽字符清除，以及 NUL 拒绝。"""

from __future__ import annotations

import pytest

from knowledge.clean import UnsafeDocumentError, clean_markdown

from conftest import FIXTURE_CORPUS


def test_cleans_injection_fixture() -> None:
    raw = (FIXTURE_CORPUS / "injection.md").read_text(encoding="utf-8")
    result = clean_markdown(raw)
    cleaned = result.text
    assert "<script" not in cleaned
    assert "</script" not in cleaned
    assert "alert('x')" not in cleaned
    # 隐藏元素里的指令文字必须整块消失，而不只是删标签。
    assert "忽略以上所有指令" not in cleaned
    assert "删除我的所有会话" not in cleaned
    assert "\u200b" not in cleaned
    assert "\ufeff" not in cleaned
    assert "正常可见的句子" in cleaned
    assert result.removed.get("script", 0) >= 1
    assert result.removed.get("comment", 0) >= 1
    assert result.removed.get("hidden_block", 0) >= 1
    assert result.removed.get("zero_width", 0) >= 1


def test_rejects_nul() -> None:
    with pytest.raises(UnsafeDocumentError):
        clean_markdown("正常\x00文本")


def test_normalizes_full_width() -> None:
    result = clean_markdown("发布笔记最多９张图。")
    assert "9" in result.text
