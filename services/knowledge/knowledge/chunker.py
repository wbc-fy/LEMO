"""按章节切片：标题路径 + 段落聚合 + 重叠；ID 稳定可复现。"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass

from . import text as text_utils
from .config import PREPROCESS

SENTENCE_END = "。！？!?；;"


@dataclass
class Chunk:
    chunk_id: str
    ordinal: int
    heading: str
    section_path: str
    text: str
    content_hash: str
    token_count: int
    tokens: str


@dataclass
class Section:
    heading: str
    section_path: str
    body: str


def sha16(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:16]


def split_sections(cleaned: str) -> list[Section]:
    lines = cleaned.split("\n")
    sections: list[Section] = []
    current_h2 = ""
    current_h3 = ""
    heading = ""
    buf: list[str] = []

    def flush() -> None:
        body = "\n".join(buf).strip()
        if not body:
            return
        path = " > ".join(part for part in (current_h2, current_h3) if part) or heading or "正文"
        sections.append(Section(heading=heading or current_h2 or "正文", section_path=path, body=body))

    for line in lines:
        stripped = line.strip()
        if stripped.startswith("### "):
            flush()
            buf = []
            current_h3 = stripped[4:].strip()
            heading = current_h3
        elif stripped.startswith("## "):
            flush()
            buf = []
            current_h2 = stripped[3:].strip()
            current_h3 = ""
            heading = current_h2
        else:
            buf.append(line)
    flush()
    return sections


def _split_long(paragraph: str, limit: int) -> list[str]:
    if len(paragraph) <= limit:
        return [paragraph]
    pieces: list[str] = []
    rest = paragraph
    while len(rest) > limit:
        cut = -1
        for index in range(min(limit, len(rest) - 1), max(limit // 2, 0), -1):
            if rest[index] in SENTENCE_END:
                cut = index + 1
                break
        if cut <= 0:
            cut = limit
        pieces.append(rest[:cut].strip())
        rest = rest[cut:].strip()
    if rest:
        pieces.append(rest)
    return pieces


def chunk_document(doc_id: str, cleaned: str) -> list[Chunk]:
    max_chars = int(PREPROCESS["chunk_max_chars"])
    overlap = int(PREPROCESS["chunk_overlap_chars"])
    sections = split_sections(cleaned)
    chunks: list[Chunk] = []
    ordinal = 0
    seen: set[str] = set()

    for section in sections:
        paragraphs: list[str] = []
        for raw in section.body.split("\n"):
            line = raw.strip()
            if not line:
                continue
            paragraphs.extend(_split_long(line, max_chars))

        current = ""
        for paragraph in paragraphs:
            candidate = f"{current}\n{paragraph}".strip() if current else paragraph
            if len(candidate) <= max_chars:
                current = candidate
                continue
            if current:
                ordinal = _emit(chunks, seen, doc_id, ordinal, section, current)
            tail = current[-overlap:] if overlap and current else ""
            current = f"{tail}\n{paragraph}".strip() if tail else paragraph
            if len(current) > max_chars:
                # 单段本身就超长：按句切干净，不再带重叠。
                for piece in _split_long(current, max_chars):
                    ordinal = _emit(chunks, seen, doc_id, ordinal, section, piece)
                current = ""
        if current:
            ordinal = _emit(chunks, seen, doc_id, ordinal, section, current)

    return chunks


def _emit(
    chunks: list[Chunk],
    seen: set[str],
    doc_id: str,
    ordinal: int,
    section: Section,
    body: str,
) -> int:
    content = body.strip()
    if not content:
        return ordinal
    chunk_id = sha16(f"{doc_id}\n{section.section_path}\n{content}")
    if chunk_id in seen:
        return ordinal
    seen.add(chunk_id)
    tokens = text_utils.fts_tokens(f"{section.section_path}\n{content}")
    chunks.append(
        Chunk(
            chunk_id=chunk_id,
            ordinal=ordinal,
            heading=section.heading,
            section_path=section.section_path,
            text=content,
            content_hash=sha16(content),
            token_count=len(tokens.split()),
            tokens=tokens,
        )
    )
    return ordinal + 1
