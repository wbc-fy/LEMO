"""路径安全：语料只允许在根目录内的普通 .md 文件，防越界、符号链接与 Windows junction。

复审 R3 要点：
- 根目录本身先判链接再 resolve（旧实现 resolve 后再判，永远为假）；
- 每一级父目录与目标文件都拒绝 symlink/junction；
- 文件字节只读一次（`read_corpus_bytes`），同时用于授权哈希与清洗解析。
"""

from __future__ import annotations

import os
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from .config import MAX_DOC_BYTES


class UnsafePathError(ValueError):
    """路径越界、指向链接、类型不符或形态不合法。"""


def is_link(path: Path) -> bool:
    """symlink 与 Windows junction 都算链接（Python 3.12+ 有 isjunction）。"""
    if path.is_symlink():
        return True
    isjunction = getattr(os.path, "isjunction", None)
    if isjunction is not None:
        try:
            return bool(isjunction(path))
        except OSError:
            return False
    return False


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


def _assert_no_link_ancestors(path: Path) -> None:
    """祖先目录也不允许是链接/junction（防止 root 本身不是链接、但父级被重定向）。"""
    absolute = path.absolute()
    for parent in absolute.parents:
        if is_link(parent):
            raise UnsafePathError(f"语料路径的祖先目录是链接：{parent}")


def assert_corpus_root(root: Path) -> Path:
    """根目录必须存在、是目录，且**本身与祖先**都不是符号链接/junction。"""
    if is_link(root):
        raise UnsafePathError(f"语料根目录不允许是链接：{root}")
    _assert_no_link_ancestors(root)
    try:
        resolved = root.resolve(strict=True)
    except OSError as exc:
        raise UnsafePathError(f"语料根目录不存在：{root}") from exc
    if not resolved.is_dir():
        raise UnsafePathError(f"语料根目录不是目录：{root}")
    if is_link(resolved):
        raise UnsafePathError(f"语料根目录解析后仍是链接：{root}")
    return resolved


def resolve_within(root: Path, relative: str) -> Path:
    """解析到 root 内的真实文件；根内任何一段是链接都拒绝。"""
    source_id = normalize_source_id(relative)
    root_resolved = assert_corpus_root(root)
    current = root_resolved
    for part in source_id.split("/"):
        current = current / part
        if is_link(current):
            raise UnsafePathError(f"来源路径含链接：{source_id}")
        if not current.exists():
            raise UnsafePathError(f"来源路径不存在：{source_id}")
    if not current.is_file():
        raise UnsafePathError(f"不是普通文件：{source_id}")
    if current.suffix.lower() != ".md":
        raise UnsafePathError(f"只接受 .md 文件：{source_id}")
    resolved = current.resolve(strict=True)
    try:
        resolved.relative_to(root_resolved)
    except ValueError as exc:
        raise UnsafePathError(f"来源路径越界：{source_id}") from exc
    if resolved != current:
        raise UnsafePathError(f"来源路径解析后仍含跳转：{source_id}")
    return resolved


@dataclass
class CorpusFile:
    source_id: str
    path: Path
    data: bytes

    @property
    def size(self) -> int:
        return len(self.data)


def read_corpus_bytes(root: Path, relative: str) -> CorpusFile:
    """路径校验 + 只读一次字节；大小/后缀在同一处校验，避免 TOCTOU。"""
    path = resolve_within(root, relative)
    data = path.read_bytes()
    if len(data) > MAX_DOC_BYTES:
        raise UnsafePathError(f"文档超过 {MAX_DOC_BYTES} 字节上限：{relative}")
    if b"\x00" in data:
        raise UnsafePathError(f"文档含 NUL 字节：{relative}")
    return CorpusFile(source_id=normalize_source_id(relative), path=path, data=data)


def list_markdown_files(root: Path) -> list[str]:
    """列出根目录下所有 .md 相对路径；隐藏文件跳过，遇到链接直接拒绝。"""
    root_resolved = assert_corpus_root(root)
    found: list[str] = []
    for dirpath, dirnames, filenames in os.walk(root_resolved, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        base = Path(dirpath)
        for name in sorted(filenames):
            if name.startswith(".") or not name.endswith(".md"):
                continue
            candidate = base / name
            if is_link(candidate):
                raise UnsafePathError(f"语料目录含链接文件：{candidate}")
            found.append(candidate.relative_to(root_resolved).as_posix())
    return found
