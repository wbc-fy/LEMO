"""路径安全：越界、绝对路径、编码绕过、符号链接。"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from knowledge.paths import (
    UnsafePathError,
    list_markdown_files,
    normalize_source_id,
    resolve_within,
)


@pytest.mark.parametrize(
    "raw",
    ["../evil.md", "a/../../b.md", "/etc/passwd", "C:/Windows/win.ini", "a/%2e%2e/b.md", "~/secret.md", "a//b.md"],
)
def test_rejects_unsafe_source_ids(raw: str) -> None:
    with pytest.raises(UnsafePathError):
        normalize_source_id(raw)


def test_normalizes_backslashes() -> None:
    assert normalize_source_id("a\\b.md") == "a/b.md"


def test_resolve_within_ok(tmp_path: Path) -> None:
    root = tmp_path / "root"
    root.mkdir()
    (root / "a.md").write_text("x", encoding="utf-8")
    assert resolve_within(root, "a.md") == (root / "a.md").resolve()


def test_resolve_rejects_missing_file(tmp_path: Path) -> None:
    root = tmp_path / "root"
    root.mkdir()
    with pytest.raises(UnsafePathError):
        resolve_within(root, "missing.md")


def test_resolve_rejects_symlink_file(tmp_path: Path) -> None:
    root = tmp_path / "root"
    root.mkdir()
    outside = tmp_path / "outside.md"
    outside.write_text("secret", encoding="utf-8")
    link = root / "link.md"
    try:
        os.symlink(outside, link)
    except (OSError, NotImplementedError):
        pytest.skip("当前平台不允许创建符号链接")
    with pytest.raises(UnsafePathError):
        resolve_within(root, "link.md")


def test_resolve_rejects_symlink_dir(tmp_path: Path) -> None:
    root = tmp_path / "root"
    root.mkdir()
    target = tmp_path / "target"
    target.mkdir()
    (target / "a.md").write_text("x", encoding="utf-8")
    link_dir = root / "sub"
    try:
        os.symlink(target, link_dir, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("当前平台不允许创建目录符号链接")
    with pytest.raises(UnsafePathError):
        resolve_within(root, "sub/a.md")


def test_list_markdown_files_skips_hidden(tmp_path: Path) -> None:
    root = tmp_path / "root"
    root.mkdir()
    (root / "a.md").write_text("x", encoding="utf-8")
    (root / "b.txt").write_text("x", encoding="utf-8")
    (root / ".hidden.md").write_text("x", encoding="utf-8")
    assert list_markdown_files(root) == ["a.md"]
