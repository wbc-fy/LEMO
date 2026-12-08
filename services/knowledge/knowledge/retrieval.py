"""混合检索（P1-B）：关键词 FTS5 + 向量余弦 + RRF；保留 keyword 作为降级路径。

安全/一致性约束：
- 精确型号保护：查询里出现机体/比例信号时，候选切片的 token 必须**同时包含**这些信号，
  防止向量近义召回把 RG-18/RG-190 当成 RG-19。
- 证据预算按 tokenizer 计数（`text.count_tokens`），窗口 + 总量双重预算。
- 查询级超时：SQLite progress handler（关键词）与逐批 deadline（向量）。
- 检索结果与 `index_version` 尽量同源：关键词/混合走 `retrieve_snapshot`。
"""

from __future__ import annotations

import time
from dataclasses import dataclass

import numpy as np

from . import text as text_utils
from .config import (
    CONFLICT_MIN_SIGNALS,
    DEFAULT_ENGINE,
    MAX_EXCERPT_CHARS,
    MAX_EXCERPT_TOKENS,
    MAX_TOTAL_EVIDENCE_TOKENS,
    RECALL_POOL,
    RETRIEVAL_TIMEOUT_MS,
    RRF_K,
    SUFFICIENT_COVERAGE,
)
from .embedding import Embedder, EmbeddingError, cosine_scores, validate_vector
from .lexical import Hit, RetrievalResult, RetrievalTimeout, extract_signals
from .store import QueryTimeout, SearchRow, Store


@dataclass
class Candidate:
    chunk_id: str
    doc_id: str
    section: str
    text: str
    tokens: str
    source_id: str
    source_url: str | None
    source_updated_at: str | None
    score: float
    coverage: float = 0.0


def _deadline(timeout_ms: float) -> float:
    return time.monotonic() + timeout_ms / 1000.0


def _check(deadline: float) -> None:
    if time.monotonic() > deadline:
        raise RetrievalTimeout("检索超过预算")


def _from_row(row: SearchRow, score: float) -> Candidate:
    return Candidate(
        chunk_id=row.chunk_id,
        doc_id=row.doc_id,
        section=row.section_path,
        text=row.text,
        tokens=row.tokens,
        source_id=row.source_id,
        source_url=row.source_url,
        source_updated_at=row.source_updated_at,
        score=score,
    )


def _coverage(candidate: Candidate, terms: set[str]) -> float:
    row_terms = set(candidate.tokens.split())
    matched = len(terms & row_terms)
    candidate.coverage = matched / len(terms) if terms else 0.0
    return candidate.coverage


def _keyword_candidates(
    store: Store, terms: set[str], pool: int, deadline: float
) -> tuple[list[Candidate], str]:
    snapshot = store.retrieve_snapshot(list(terms), pool, deadline_ms=max(1.0, (deadline - time.monotonic()) * 1000))
    candidates = []
    for row in snapshot.rows:
        candidate = _from_row(row, 0.0)
        if _coverage(candidate, terms) > 0:
            candidates.append(candidate)
    candidates.sort(key=lambda item: (-item.coverage, item.chunk_id))
    return candidates[:pool], snapshot.index_version


def _vector_candidates(
    store: Store, embedder: Embedder, query: str, pool: int, deadline: float
) -> tuple[list[Candidate], str]:
    rows = store.load_vectors(embedder.revision)
    if not rows:
        return [], store.index_version()
    query_vector = validate_vector(embedder.embed([query])[0], embedder.dim)
    matrix = np.empty((len(rows), embedder.dim), dtype=np.float32)
    candidates: list[Candidate] = []
    for index, row in enumerate(rows):
        if index % 512 == 0:
            _check(deadline)
        dim = int(row["dim"])
        if dim != embedder.dim:
            raise EmbeddingError(f"向量维度与模型不一致：库 {dim} vs 模型 {embedder.dim}")
        vector = validate_vector(np.frombuffer(row["vec"], dtype=np.float32), embedder.dim)
        matrix[index] = vector
        candidates.append(
            Candidate(
                chunk_id=str(row["chunk_id"]),
                doc_id=str(row["doc_id"]),
                section=str(row["section_path"]),
                text=str(row["text"]),
                tokens=str(row["tokens"]),
                source_id=str(row["source_id"]),
                source_url=None if row["source_url"] is None else str(row["source_url"]),
                source_updated_at=None if row["source_updated_at"] is None else str(row["source_updated_at"]),
                score=0.0,
            )
        )
    scores = cosine_scores(matrix, query_vector)
    for candidate, score in zip(candidates, scores):
        candidate.score = float(score)
    candidates.sort(key=lambda item: (-item.score, item.chunk_id))
    return candidates[:pool], store.index_version()


def _filter_model_signals(candidates: list[Candidate], signals: set[str]) -> list[Candidate]:
    if not signals:
        return candidates
    return [candidate for candidate in candidates if signals.issubset(set(candidate.tokens.split()))]


def _excerpt(candidate: Candidate, terms: set[str], token_limit: int, counter=None) -> str:
    normalized = text_utils.normalize(candidate.text)
    positions = [normalized.find(term) for term in terms if term in normalized]
    positions = [pos for pos in positions if pos >= 0]
    start = max(0, min(positions) - 40) if positions else 0
    window = normalized[start : start + MAX_EXCERPT_CHARS]
    prefix = "…" if start > 0 else ""
    suffix = "…" if start + MAX_EXCERPT_CHARS < len(normalized) else ""
    counter = counter or text_utils.count_tokens
    text_value = f"{prefix}{window}{suffix}"
    if counter(text_value) <= token_limit:
        return text_value
    low, high = 0, len(text_value)
    while low < high:
        mid = (low + high + 1) // 2
        if counter(text_value[:mid]) <= token_limit:
            low = mid
        else:
            high = mid - 1
    return text_value[:low]


def _rrf(keyword: list[Candidate], vector: list[Candidate]) -> list[Candidate]:
    fused: dict[str, Candidate] = {}
    scores: dict[str, float] = {}
    for rank, candidate in enumerate(keyword, start=1):
        fused.setdefault(candidate.chunk_id, candidate)
        scores[candidate.chunk_id] = scores.get(candidate.chunk_id, 0.0) + 1.0 / (RRF_K + rank)
    for rank, candidate in enumerate(vector, start=1):
        fused.setdefault(candidate.chunk_id, candidate)
        scores[candidate.chunk_id] = scores.get(candidate.chunk_id, 0.0) + 1.0 / (RRF_K + rank)
    ordered = sorted(fused.values(), key=lambda item: (-scores[item.chunk_id], item.chunk_id))
    for candidate in ordered:
        candidate.score = round(scores[candidate.chunk_id], 6)
    return ordered


def retrieve_engine(
    store: Store,
    query: str,
    top_k: int,
    *,
    embedder: Embedder | None = None,
    engine: str = DEFAULT_ENGINE,
    timeout_ms: float = RETRIEVAL_TIMEOUT_MS,
    sufficient_threshold: float | None = None,
    token_counter=None,
) -> RetrievalResult:
    engine = (engine or DEFAULT_ENGINE).lower()
    if engine not in {"keyword", "vector", "hybrid"}:
        raise ValueError(f"未知引擎：{engine}")
    if engine in {"vector", "hybrid"} and embedder is None:
        raise EmbeddingError(f"{engine} 引擎需要 embedder")

    started = time.monotonic()
    deadline = _deadline(timeout_ms)
    normalized = text_utils.normalize_query(query)
    terms = set(text_utils.query_terms(normalized))
    if not terms:
        return RetrievalResult("empty", "none", store.index_version(), [], 0, 0.0)

    store.assert_retrieval_allowed()
    signals = extract_signals(normalized)
    version = store.index_version()
    try:
        keyword: list[Candidate] = []
        vector: list[Candidate] = []
        if engine in {"keyword", "hybrid"}:
            keyword, version = _keyword_candidates(store, terms, RECALL_POOL, deadline)
        if engine in {"vector", "hybrid"}:
            vector, version = _vector_candidates(store, embedder, normalized, RECALL_POOL, deadline)  # type: ignore[arg-type]

        keyword = _filter_model_signals(keyword, signals)
        vector = _filter_model_signals(vector, signals)

        if engine == "keyword":
            selected = keyword[:top_k]
            for candidate in selected:
                candidate.score = round(candidate.coverage, 4)
        elif engine == "vector":
            selected = vector[:top_k]
        else:
            selected = _rrf(keyword, vector)[:top_k]
    except QueryTimeout as exc:
        raise RetrievalTimeout("索引查询超时") from exc

    _check(deadline)
    if not selected:
        return RetrievalResult("empty", "none", version, [], len(terms), (time.monotonic() - started) * 1000)

    counter = token_counter
    if counter is None and embedder is not None and hasattr(embedder, "count_tokens"):
        counter = embedder.count_tokens
    hits: list[Hit] = []
    budget = 0
    for candidate in selected:
        excerpt = _excerpt(candidate, terms, MAX_EXCERPT_TOKENS, counter)
        tokens_used = (counter or text_utils.count_tokens)(excerpt)
        if hits and budget + tokens_used > MAX_TOTAL_EVIDENCE_TOKENS:
            break
        budget += tokens_used
        hits.append(
            Hit(
                chunk_id=candidate.chunk_id,
                doc_id=candidate.doc_id,
                section=candidate.section,
                excerpt=excerpt,
                source_type="user_help",
                source_id=candidate.source_id,
                source_url=candidate.source_url,
                source_updated_at=candidate.source_updated_at,
                score=candidate.score,
                matched_terms=len(terms & set(candidate.tokens.split())),
            )
        )

    if len(signals) >= CONFLICT_MIN_SIGNALS:
        covered = any(signals.issubset(set(candidate.tokens.split())) for candidate in keyword + vector)
        if not covered:
            return RetrievalResult("ok", "conflict", version, hits, len(terms), (time.monotonic() - started) * 1000)

    best = max(hits, key=lambda hit: hit.matched_terms)
    threshold = SUFFICIENT_COVERAGE if sufficient_threshold is None else sufficient_threshold
    coverage = best.matched_terms / len(terms) if terms else 0.0
    status = "sufficient" if coverage >= threshold and best.matched_terms >= min(2, len(terms)) else "insufficient"
    return RetrievalResult("ok", status, version, hits, len(terms), (time.monotonic() - started) * 1000)
