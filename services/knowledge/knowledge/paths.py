"""路径安全：语料只允许在根目录内的普通文件，防越界与符号链接绕过。"""

from __future__ import annotations

import os
import unicodedata
from pathlib import Path


class UnsafePathError(ValueError):
    """路径越界、指向符号链接或形态不合法。"""


def normalize_source_id(raw: str) -> str:
    """把来源声明归一成 POSIX 相对路径；任何可疑形态直接拒绝。"""
    if not isinstance(raw, str) or not raw.strip():
        raise UnsafePathError("来源路径为空")
    candidate = unicodedata.normalize("NFC", raw.strip()).replace("\\", "/")
    if "%" in candidate:
        raise UnsafePathError("来源路径不允许百分号编码")
    if candidate.startswith("/") or (len(candidate) > 1 and candidate[1] == ":"):
        raise UnsafePathError("来源路径必须是相对路径")
    parts = candidate.split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise UnsafePathError("来源路径含空段或 ..")
    if any(part.startswith("~") for part in parts):
        raise UnsafePathError("来源路径不允许 ~")
    return "/".join(parts)


def resolve_within(root: Path, relative: str) -> Path:
    """解析到 root 内的真实文件；根内任何一段是符号链接都拒绝。"""
    source_id = normalize_source_id(relative)
    root_resolved = root.resolve(strict=True)
    current = root_resolved
    for part in source_id.split("/"):
        current = current / part
        if current.is_symlink():
            raise UnsafePathError(f"来源路径含符号链接：{source_id}")
    if not current.is_file():
        raise UnsafePathError(f"不是普通文件：{source_id}")
    resolved = current.resolve(strict=True)
    try:
        resolved.relative_to(root_resolved)
    except ValueError as exc:
        raise UnsafePathError(f"来源路径越界：{source_id}") from exc
    if resolved != current:
        raise UnsafePathError(f"来源路径解析后仍含跳转：{source_id}")
    return resolved


def assert_corpus_root(root: Path) -> Path:
    root_resolved = root.resolve(strict=True)
    if not root_resolved.is_dir():
        raise UnsafePathError(f"语料根目录不存在或不是目录：{root}")
    if root_resolved.is_symlink():
        raise UnsafePathError(f"语料根目录不允许是符号链接：{root}")
    return root_resolved


def list_markdown_files(root: Path) -> list[str]:
    """列出根目录下所有 .md 相对路径（跳过隐藏文件与子目录中的符号链接）。"""
    root_resolved = assert_corpus_root(root)
    found: list[str] = []
    for dirpath, dirnames, filenames in os.walk(root_resolved, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        base = Path(dirpath)
        for name in sorted(filenames):
            if name.startswith(".") or not name.endswith(".md"):
                continue
            candidate = base / name
            if candidate.is_symlink():
                raise UnsafePathError(f"语料目录含符号链接文件：{candidate}")
            found.append(candidate.relative_to(root_resolved).as_posix())
    return found
