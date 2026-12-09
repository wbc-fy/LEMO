"""关键词检索与证据状态判定（P1-A）。

evidence_status 四态：
- sufficient：有命中，且最佳切片的查询词元覆盖率达到启发式阈值。
  **这是检索启发式状态，不是事实可信度**；P2 不得把 sufficient 当作唯一放行依据（复审 R11）。
- insufficient：有命中但覆盖不足；没有产品资料时允许出现。
- conflict：查询含 >=2 个机体/比例信号，且没有切片同时覆盖它们。
- none：没有命中。

检索结果使用 `Store.retrieve_snapshot()`：版本与命中行来自同一个读事务（R4）。
返回给模型的 excerpt 是**命中词附近的有界窗口**，不是整片（R5/R12）。
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass

from . import text as text_utils
from .config import (
    CONFLICT_MIN_SIGNALS,
    MAX_EXCERPT_CHARS,
    MAX_TOTAL_EXCERPT_CHARS,
    RETRIEVAL_TIMEOUT_MS,
    SIGNAL_FAMILIES,
    SIGNAL_SCALES,
    SUFFICIENT_COVERAGE,
)
from .store import SearchRow, Store


class RetrievalTimeout(RuntimeError):
    """检索超过内部预算（默认 800ms）。"""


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
    # S1：两路原始评分与名次（融合排序分在 score）。
    keyword_score: float | None = None
    vector_score: float | None = None
    rank_keyword: int | None = None
    rank_vector: int | None = None


@dataclass
class RetrievalResult:
    status: str
    evidence_status: str
    index_version: str
    hits: list[Hit]
    query_terms: int
    elapsed_ms: float = 0.0
    # 兼容性澄清提示（仅 conflict 且由通用兼容性判定触发时非空）。
    clarify_prompt: str = ""
    # 权限边界说明（请求实时/他人/受限数据但公开知识库无法提供时非空）。
    boundary_note: str = ""


def extract_signals(normalized_query: str) -> set[str]:
    tokens = set(text_utils.tokenize(normalized_query))
    signals = {token for token in tokens if token in SIGNAL_FAMILIES}
    # 型号复合词（rg18 / mg19 / rg190）必须整体作为信号，否则"rg"会把相近型号全放进来。
    for token in tokens:
        if re.fullmatch(r"[a-z]{1,6}\d{1,4}", token):
            signals.add(token)
    # 分隔写法（"RG 18" / "RG-18"）也归一成复合信号。
    for match in re.finditer(r"\b([a-z]{1,6})\s+([0-9]{1,4})\b", normalized_query):
        signals.add(f"{match.group(1)}{match.group(2)}")
    compact_query = text_utils.compact(normalized_query)
    for scale in SIGNAL_SCALES:
        if scale in compact_query:
            signals.add(scale)
    return signals


def _excerpt_window(text: str, terms: set[str], limit: int) -> str:
    """从命中词首次出现的位置附近截取窗口；找不到就从开头截。"""
    normalized = text_utils.normalize(text)
    positions = [normalized.find(term) for term in terms if term in normalized]
    positions = [pos for pos in positions if pos >= 0]
    start = max(0, min(positions) - 40) if positions else 0
    window = normalized[start : start + limit]
    prefix = "…" if start > 0 else ""
    suffix = "…" if start + limit < len(normalized) else ""
    return f"{prefix}{window}{suffix}"


def retrieve(
    store: Store,
    query: str,
    top_k: int,
    *,
    timeout_ms: float = RETRIEVAL_TIMEOUT_MS,
) -> RetrievalResult:
    started = time.monotonic()
    deadline = started + timeout_ms / 1000.0

    normalized = text_utils.normalize_query(query)
    terms = text_utils.query_terms(normalized)
    if not terms:
        return RetrievalResult("empty", "none", store.index_version(), [], 0, 0.0)

    # T1：授权健康不是 ok 时失败关闭，绝不继续用旧索引回答。
    store.assert_retrieval_allowed()
    snapshot = store.retrieve_snapshot(terms, top_k)
    if time.monotonic() > deadline:
        raise RetrievalTimeout(f"检索超过 {timeout_ms:.0f}ms 预算")
    term_set = set(terms)
    scored: list[tuple[float, int, SearchRow, set[str]]] = []

    for row in snapshot.rows:
        if time.monotonic() > deadline:
            raise RetrievalTimeout(f"检索超过 {timeout_ms:.0f}ms 预算")
        row_terms = set(row.tokens.split())
        matched = len(term_set & row_terms)
        if matched == 0:
            continue
        coverage = matched / len(term_set)
        scored.append((coverage, matched, row, row_terms))

    scored.sort(key=lambda item: (-item[0], -item[1], item[2].chunk_id))

    hits: list[Hit] = []
    budget = 0
    for coverage, matched, row, _ in scored[:top_k]:
        if time.monotonic() > deadline:
            raise RetrievalTimeout(f"检索超过 {timeout_ms:.0f}ms 预算")
        excerpt = _excerpt_window(row.text, term_set, MAX_EXCERPT_CHARS)
        if hits and budget + len(excerpt) > MAX_TOTAL_EXCERPT_CHARS:
            break
        budget += len(excerpt)
        hits.append(
            Hit(
                chunk_id=row.chunk_id,
                doc_id=row.doc_id,
                section=row.section_path,
                excerpt=excerpt,
                source_type="user_help",
                source_id=row.source_id,
                source_url=row.source_url,
                source_updated_at=row.source_updated_at,
                score=round(coverage, 4),
                matched_terms=matched,
            )
        )

    elapsed = (time.monotonic() - started) * 1000
    if not hits:
        return RetrievalResult("empty", "none", snapshot.index_version, [], len(term_set), elapsed)

    signals = extract_signals(normalized)
    if len(signals) >= CONFLICT_MIN_SIGNALS:
        covered = any(signals.issubset(row_terms) for _, _, _, row_terms in scored)
        if not covered:
            return RetrievalResult("ok", "conflict", snapshot.index_version, hits, len(term_set), elapsed)

    best_coverage, best_matched, _, _ = scored[0]
    required_matched = min(2, len(term_set))
    if best_coverage >= SUFFICIENT_COVERAGE and best_matched >= required_matched:
        status = "sufficient"
    else:
        status = "insufficient"
    return RetrievalResult("ok", status, snapshot.index_version, hits, len(term_set), elapsed)
