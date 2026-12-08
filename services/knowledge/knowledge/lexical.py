"""关键词检索与证据状态判定（P1-A 唯一检索实现）。

evidence_status 四态（复审要求）：
- sufficient：有命中，且最佳切片能覆盖足够多的查询词元（>= SUFFICIENT_COVERAGE），
  说明"库里确实有能回答这段的资料"。
- insufficient：有命中但覆盖不足（或只命中型号名），属于"相关但证据不足"；
  没有产品资料时允许返回该状态，由 P2 决定如何措辞。
- conflict：查询里出现 >=2 个机体/比例信号，且没有任何切片同时覆盖它们，
  说明资料互相冲突或不足以消歧，必须澄清。
- none：完全没有命中。

注意：这是**检索状态**，不是回答行为。P2 的回答（是否拒答、是否带引用）单独验收。
"""

from __future__ import annotations

from dataclasses import dataclass

from . import text as text_utils
from .config import (
    CONFLICT_MIN_SIGNALS,
    SIGNAL_FAMILIES,
    SIGNAL_SCALES,
    SUFFICIENT_COVERAGE,
)
from .store import SearchRow, Store


@dataclass
class Hit:
    chunk_id: str
    doc_id: str
    section: str
    excerpt: str
    source_type: str
    source_id: str
    source_url: str | None
    source_updated_at: str | None
    score: float
    matched_terms: int


@dataclass
class RetrievalResult:
    status: str
    evidence_status: str
    index_version: str
    hits: list[Hit]
    query_terms: int


def extract_signals(normalized_query: str) -> set[str]:
    tokens = set(text_utils.tokenize(normalized_query))
    signals = {token for token in tokens if token in SIGNAL_FAMILIES}
    compact_query = text_utils.compact(normalized_query)
    for scale in SIGNAL_SCALES:
        if scale in compact_query:
            signals.add(scale)
    return signals


def _excerpt(text: str, limit: int = 160) -> str:
    flat = " ".join(text.split())
    return flat if len(flat) <= limit else flat[: limit - 1] + "…"


def retrieve(store: Store, query: str, top_k: int) -> RetrievalResult:
    normalized = text_utils.normalize_query(query)
    terms = text_utils.query_terms(normalized)
    version = store.index_version()
    if not terms:
        return RetrievalResult("empty", "none", version, [], 0)

    rows: list[SearchRow] = store.search(terms, top_k)
    term_set = set(terms)
    scored: list[tuple[float, int, SearchRow, set[str]]] = []

    for row in rows:
        row_terms = set(row.tokens.split())
        matched = len(term_set & row_terms)
        if matched == 0:
            continue
        coverage = matched / len(term_set)
        scored.append((coverage, matched, row, row_terms))

    scored.sort(key=lambda item: (-item[0], -item[1], item[2].chunk_id))
    hits: list[Hit] = []
    for coverage, matched, row, _ in scored[:top_k]:
        hits.append(
            Hit(
                chunk_id=row.chunk_id,
                doc_id=row.doc_id,
                section=row.section_path,
                excerpt=_excerpt(row.text),
                source_type="user_help",
                source_id=row.source_id,
                source_url=row.source_url,
                source_updated_at=row.source_updated_at,
                score=round(coverage, 4),
                matched_terms=matched,
            )
        )

    if not hits:
        return RetrievalResult("empty", "none", version, [], len(term_set))

    signals = extract_signals(normalized)
    if len(signals) >= CONFLICT_MIN_SIGNALS:
        covered = any(signals.issubset(row_terms) for _, _, _, row_terms in scored)
        if not covered:
            return RetrievalResult("ok", "conflict", version, hits, len(term_set))

    best_coverage, best_matched, _, _ = scored[0]
    required_matched = min(2, len(term_set))
    if best_coverage >= SUFFICIENT_COVERAGE and best_matched >= required_matched:
        status = "sufficient"
    else:
        status = "insufficient"
    return RetrievalResult("ok", status, version, hits, len(term_set))
