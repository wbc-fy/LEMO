"""混合检索（P1-B / PR #134 R3/R4）：FTS5 + 向量 + RRF，统一读快照。

- R3：授权健康、关键词候选、向量候选与 `index_version` 全部来自 `Store.hybrid_snapshot()` 的同一读事务。
- R4：向量最低相关性过滤；型号冲突在信号过滤前判定；sufficient 只用关键词覆盖率或向量余弦，
  **不用 RRF 分数**（RRF 只是排序融合，不是置信度）。
- 精确型号保护：查询出现复合型号/机体/比例信号时，候选必须整体包含全部信号。
"""

from __future__ import annotations

import concurrent.futures
import os
import re
import threading
import time
from dataclasses import dataclass

import numpy as np

from . import text as text_utils
from .compat import analyse_compatibility, looks_like_comparison
from .intent import analyse_request_intent
from .config import (
    CONFLICT_MIN_SIGNALS,
    DEFAULT_ENGINE,
    HYBRID_KEYWORD_MIN,
    MIN_VECTOR_SCORE as MIN_VECTOR_SCORE_CONFIG,
    HYBRID_KEYWORD_OVERRIDE,
    KEYWORD_SUFFICIENT,
    MODELS_NAMESPACE,
    VECTOR_SUFFICIENT,
    MAX_EXCERPT_CHARS,
    MAX_EXCERPT_TOKENS,
    MAX_TOTAL_EVIDENCE_TOKENS,
    RECALL_POOL,
    RETRIEVAL_TIMEOUT_MS,
    RRF_K,
    RRF_VECTOR_WEIGHT,
    SUFFICIENT_COVERAGE,
)
from .embedding import Embedder, EmbeddingError, cosine_scores, validate_vector
from .lexical import Hit, RetrievalResult, RetrievalTimeout, extract_signals
from .store import IndexUnavailable, QueryTimeout, SearchRow, Store

# 向量最低相关性：低于该余弦的候选直接丢弃（与足够阈值分开，配置见 config）。
MIN_VECTOR_SCORE = MIN_VECTOR_SCORE_CONFIG
# sufficient 的向量分支阈值（core 集校准，见 config）。
VECTOR_SUFFICIENT_SCORE = VECTOR_SUFFICIENT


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
    semantic: float = 0.0
    # S1：两路原始评分与名次（score 是融合排序分）
    keyword_score: float | None = None
    vector_score: float | None = None
    rank_keyword: int | None = None
    rank_vector: int | None = None


def _deadline(timeout_ms: float) -> float:
    return time.monotonic() + timeout_ms / 1000.0


def _remaining_ms(deadline: float) -> float:
    return max(0.0, (deadline - time.monotonic()) * 1000)


def _check(deadline: float) -> None:
    if time.monotonic() > deadline:
        raise RetrievalTimeout("检索超过预算")


# ---- S2/R1：共享有界执行器，限制模型推理并发与等待队列 ----
EMBED_MAX_WORKERS = int(os.getenv("KNOWLEDGE_EMBED_WORKERS", "1"))
EMBED_MAX_QUEUE = int(os.getenv("KNOWLEDGE_EMBED_QUEUE", "2"))
EMBED_CAPACITY = max(1, EMBED_MAX_WORKERS + EMBED_MAX_QUEUE)
_EMBED_EXECUTOR = concurrent.futures.ThreadPoolExecutor(
    max_workers=max(1, EMBED_MAX_WORKERS), thread_name_prefix="lemo-embed"
)
_EMBED_SLOTS = threading.BoundedSemaphore(value=EMBED_CAPACITY)
_STATS_LOCK = threading.Lock()
_EMBED_STATS = {
    "submitted": 0,
    "timeouts": 0,
    "cancelled": 0,
    "completed": 0,
    "rejected": 0,
    "submit_failed": 0,
}
# 瞬时计量：inflight = 占用槽位（运行中 + 排队），running = 真正在推理，queued = inflight - running
_EMBED_GAUGES = {"inflight": 0, "running": 0, "max_inflight": 0, "max_running": 0}
_SLOTS_RELEASED = {"count": 0}  # 防止重复释放（诊断用）


def embed_stats() -> dict[str, int]:
    with _STATS_LOCK:
        return {**_EMBED_STATS, **_EMBED_GAUGES}


def _bump(key: str) -> None:
    with _STATS_LOCK:
        _EMBED_STATS[key] = _EMBED_STATS.get(key, 0) + 1


class _Slot:
    """一次推理占用的容量凭证；释放必须幂等，且只在任务真正结束/确认取消后发生。"""

    __slots__ = ("released",)

    def __init__(self) -> None:
        self.released = False

    def release(self) -> bool:
        with _STATS_LOCK:
            if self.released:
                _SLOTS_RELEASED["count"] += 1  # 重复释放只计数，不重复归还信号量
                return False
            self.released = True
            _EMBED_GAUGES["inflight"] -= 1
        _EMBED_SLOTS.release()
        return True


def _run_embedding(embedder: Embedder, query: str, slot: _Slot) -> np.ndarray:
    with _STATS_LOCK:
        _EMBED_GAUGES["running"] += 1
        _EMBED_GAUGES["max_running"] = max(_EMBED_GAUGES["max_running"], _EMBED_GAUGES["running"])
    try:
        return embedder.embed_query(query)
    finally:
        with _STATS_LOCK:
            _EMBED_GAUGES["running"] -= 1
        # 任务真正结束时才归还容量：超时但仍在后台跑的推理继续占坑。
        slot.release()


def _embed_query_with_deadline(embedder: Embedder, query: str, deadline: float) -> np.ndarray:
    """R1：共享执行器 + 有界队列，容量只在任务真正结束/成功取消后归还。

    - 排队等待与推理共享同一个**绝对截止时间**：先扣排队耗时，再用剩余预算等结果。
    - 队列满（运行 + 排队 > capacity）立即拒绝，不无限堆积后台任务。
    - 超时后 `cancel()` 成功 = 任务从未开始，可立即归还容量（cancelled）；
      已在执行 = 无法强杀，容量由 `_run_embedding` 的 finally 在该任务真正结束时归还（timeouts）。
    - submit 失败（执行器关闭等）也归还容量，避免泄漏。
    """
    def remaining(limit: float | None = None) -> float:
        left = deadline - time.monotonic()
        if limit is not None:
            left = min(left, limit)
        return max(0.0, left)

    wait_budget = remaining()
    if wait_budget <= 0:
        _bump("rejected")
        raise RetrievalTimeout("检索预算耗尽，未进入模型推理")

    if not _EMBED_SLOTS.acquire(timeout=wait_budget):
        _bump("rejected")
        raise RetrievalTimeout("模型推理队列已满")

    slot = _Slot()
    with _STATS_LOCK:
        _EMBED_GAUGES["inflight"] += 1
        _EMBED_GAUGES["max_inflight"] = max(_EMBED_GAUGES["max_inflight"], _EMBED_GAUGES["inflight"])

    try:
        future = _EMBED_EXECUTOR.submit(_run_embedding, embedder, query, slot)
    except Exception as exc:  # RuntimeError: cannot schedule new futures after shutdown
        slot.release()
        _bump("submit_failed")
        raise EmbeddingError(f"模型执行器不可用：{exc}") from exc

    _bump("submitted")
    infer_budget = remaining()
    if infer_budget <= 0:
        if future.cancel():
            slot.release()
            _bump("cancelled")
        else:
            _bump("timeouts")
        raise RetrievalTimeout("排队已耗尽检索预算（推理未开始或已放弃等待）")

    try:
        result = future.result(timeout=infer_budget)
        _bump("completed")
        return result
    except concurrent.futures.TimeoutError as exc:
        if future.cancel():
            slot.release()  # 从未开始：立即归还容量
            _bump("cancelled")
            detail = "（已取消，未开始执行）"
        else:
            # 已在执行：不归还容量，等 _run_embedding finally 真正结束
            _bump("timeouts")
            detail = "（推理仍在后台完成，容量在任务结束时归还）"
        raise RetrievalTimeout(f"模型推理超过 {infer_budget * 1000:.0f}ms 预算{detail}") from exc
    except Exception:
        if future.cancel():
            slot.release()
        raise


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


def _from_vector_row(row) -> Candidate:
    return Candidate(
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


def _coverage(candidate: Candidate, terms: set[str]) -> float:
    row_terms = set(candidate.tokens.split())
    matched = len(terms & row_terms)
    candidate.coverage = matched / len(terms) if terms else 0.0
    return candidate.coverage


def _keyword_candidates(rows: list[SearchRow], terms: set[str]) -> list[Candidate]:
    candidates = []
    for row in rows:
        candidate = _from_row(row, 0.0)
        if _coverage(candidate, terms) > 0:
            candidates.append(candidate)
    candidates.sort(key=lambda item: (-item.coverage, item.chunk_id))
    return candidates


def _vector_candidates(
    rows: list, embedder: Embedder, query_vector: np.ndarray, deadline: float
) -> list[Candidate]:
    if not rows:
        return []
    matrix = np.empty((len(rows), embedder.dim), dtype=np.float32)
    candidates: list[Candidate] = []
    for index, row in enumerate(rows):
        if index % 512 == 0:
            _check(deadline)
        if int(row["dim"]) != embedder.dim:
            raise EmbeddingError(f"向量维度与模型不一致：库 {row['dim']} vs 模型 {embedder.dim}")
        matrix[index] = validate_vector(np.frombuffer(row["vec"], dtype=np.float32), embedder.dim)
        candidates.append(_from_vector_row(row))
    scores = cosine_scores(matrix, query_vector)
    filtered: list[Candidate] = []
    for candidate, score in zip(candidates, scores):
        candidate.semantic = float(score)
        candidate.score = float(score)
        if candidate.semantic >= MIN_VECTOR_SCORE:
            filtered.append(candidate)
    filtered.sort(key=lambda item: (-item.semantic, item.chunk_id))
    return filtered


def _compat_haystack(candidates: list[Candidate]) -> str:
    """兼容性判定用的文本：只看命中的前若干切片，避免整库噪声。"""
    return "\n".join(candidate.text for candidate in candidates[:5])


_SCALE_RE = re.compile(r"(?<![0-9])1\s*/\s*([0-9]{2,4})(?![0-9])")


def _model_signals(query: str) -> set[str]:
    # RG 1/144 的分子不是型号 RG1。品番中的 160 等数字也不是比例。
    scales = {"1/" + denominator for denominator in _SCALE_RE.findall(query)}
    items = set(ITEM_NO_RE.findall(query))
    remaining = ITEM_NO_RE.sub(" ", _SCALE_RE.sub(" ", query))
    return extract_signals(remaining) | scales | items


def _covers_signals(candidate: Candidate, signals: set[str]) -> bool:
    tokens = set(candidate.tokens.split())
    if any("/" in signal for signal in signals):
        tokens.update("1/" + denominator for denominator in _SCALE_RE.findall(candidate.text))
    return signals.issubset(tokens)


def _filter_model_signals(candidates: list[Candidate], signals: set[str]) -> list[Candidate]:
    if not signals:
        return candidates
    return [candidate for candidate in candidates if _covers_signals(candidate, signals)]


def _excerpt(candidate: Candidate, terms: set[str], token_limit: int, counter) -> str:
    normalized = text_utils.normalize(candidate.text)
    positions = [normalized.find(term) for term in terms if term in normalized]
    positions = [pos for pos in positions if pos >= 0]
    start = max(0, min(positions) - 40) if positions else 0
    window = normalized[start : start + MAX_EXCERPT_CHARS]
    prefix = "…" if start > 0 else ""
    suffix = "…" if start + MAX_EXCERPT_CHARS < len(normalized) else ""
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


def _rrf(keyword: list[Candidate], vector: list[Candidate], vector_weight: float = None) -> list[Candidate]:
    """S1：融合只用于排序，但两路原始分与名次必须保留在候选上，不能被 RRF 覆盖。

    向量权重 >1：真实模型向量召回明显强于关键词（bge-small core 92% vs 80%），
    未加权的 RRF 会让关键词候选挤掉更准的向量命中。
    """
    weight = RRF_VECTOR_WEIGHT if vector_weight is None else vector_weight
    fused: dict[str, Candidate] = {}
    scores: dict[str, float] = {}
    for rank, candidate in enumerate(keyword, start=1):
        fused.setdefault(candidate.chunk_id, candidate)
        candidate.rank_keyword = rank
        candidate.keyword_score = round(candidate.coverage, 4)
        scores[candidate.chunk_id] = scores.get(candidate.chunk_id, 0.0) + 1.0 / (RRF_K + rank)
    for rank, candidate in enumerate(vector, start=1):
        merged = fused.setdefault(candidate.chunk_id, candidate)
        merged.rank_vector = rank
        merged.vector_score = round(candidate.semantic, 6)
        scores[candidate.chunk_id] = scores.get(candidate.chunk_id, 0.0) + weight / (RRF_K + rank)
    ordered = sorted(fused.values(), key=lambda item: (-scores[item.chunk_id], item.chunk_id))
    for candidate in ordered:
        candidate.score = round(scores[candidate.chunk_id], 6)  # 仅排序分，不是置信度
    return ordered


ITEM_NO_RE = re.compile(r"(?<!\d)\d{7}(?!\d)")
# 精确名称边界：中日文/假名/字母数字都算"词内"，避免"神高达"命中"地狱死神高达"。
_WORD_CHAR = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaffa-z0-9]")


def _exact_phrase_in_text(query: str, text: str) -> bool:
    """查询串出现在文本里，且两侧不是词内字符；避免长名称的子串误命中。"""
    start = 0
    while True:
        index = text.find(query, start)
        if index < 0:
            return False
        before = text[index - 1] if index > 0 else ""
        after = text[index + len(query)] if index + len(query) < len(text) else ""
        if not _WORD_CHAR.match(before) and not _WORD_CHAR.match(after):
            return True
        start = index + 1


def _source_type_for(source_id: str) -> str:
    """按 source_id 前缀派发来源类型（help 保持 user_help，不改冻结行为）。"""
    if source_id.startswith("docs/models/profiles/"):
        return "model_profile"
    if source_id.startswith("docs/models/guides/"):
        return "model_guide"
    return "user_help"


def _models_exact_rerank(
    selected: list[Candidate],
    normalized_query: str,
    keyword: list[Candidate],
    vector: list[Candidate],
    top_k: int,
) -> list[Candidate]:
    """docs/models：品番精确命中与完整名称精确命中必须排前。

    BGE-small-zh 对纯数字和日文名的余弦偏低，RRF 的向量权重会把"另一个品番/另一个
    同名机体"排到第一。这里只做**确定性精确匹配**重排：
    - 7 位品番必须完整出现在候选 token 里；
    - 查询串必须完整出现在候选文本里（用于英文名/日文名/中文全名）。
    不改 docs/help 的融合、阈值或候选集，只在 docs/models 命名空间启用。
    """
    if len(normalized_query) < 2:
        return selected
    pool: dict[str, Candidate] = {}
    for candidate in [*keyword, *vector, *selected]:
        pool.setdefault(candidate.chunk_id, candidate)

    identifiers = set(ITEM_NO_RE.findall(normalized_query))
    id_exact = [
        candidate
        for candidate in pool.values()
        if identifiers & set(candidate.tokens.split())
    ]
    id_exact.sort(key=lambda item: (-item.coverage, item.chunk_id))
    id_ids = {candidate.chunk_id for candidate in id_exact}

    text_exact = [
        candidate
        for candidate in pool.values()
        if candidate.chunk_id not in id_ids
        and _exact_phrase_in_text(normalized_query, text_utils.normalize(candidate.text))
    ]
    text_exact.sort(key=lambda item: (-item.coverage, item.chunk_id))

    exact = id_exact + text_exact
    if not exact:
        return selected
    exact_ids = {candidate.chunk_id for candidate in exact}
    for candidate in exact:
        candidate.score = max(candidate.score, 1.0)
        if candidate.keyword_score is None:
            candidate.keyword_score = round(candidate.coverage, 4)
    return (exact + [item for item in selected if item.chunk_id not in exact_ids])[:top_k]


def retrieve_engine(
    store: Store,
    query: str,
    top_k: int,
    *,
    embedder: Embedder | None = None,
    engine: str = DEFAULT_ENGINE,
    timeout_ms: float = RETRIEVAL_TIMEOUT_MS,
    sufficient_threshold: float | None = None,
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
    # docs/models 的日文名不在冻结 CJK 分词范围内；只在标准分词为空时补假名词元，
    # 让纯日文查询进入向量召回。docs/help 永不走到这里。
    if not terms and store.namespace == MODELS_NAMESPACE:
        terms = set(text_utils.models_query_terms(normalized))
    # G13 整改（R1）：意图与边界说明必须在**任何**返回路径之前算好，
    # 否则纯标点/无有效检索词会在下面提前 return 时引用未定义变量（HTTP 500）。
    request_intent = analyse_request_intent(normalized)
    boundary_note = request_intent.note() if request_intent.wants_actual_data else ""
    if not terms:
        return RetrievalResult(
            "empty", "none", store.index_version(), [], 0, 0.0, boundary_note=boundary_note
        )

    signals = _model_signals(normalized) if store.namespace == MODELS_NAMESPACE else extract_signals(normalized)
    need_keyword = engine in {"keyword", "hybrid"}
    need_vectors = engine in {"vector", "hybrid"}

    query_vector = None
    if need_vectors:
        _check(deadline)
        query_vector = validate_vector(
            _embed_query_with_deadline(embedder, normalized, deadline), embedder.dim  # type: ignore[arg-type]
        )
        _check(deadline)

    try:
        snapshot = store.hybrid_snapshot(
            list(terms),
            RECALL_POOL,
            model_revision=("none" if embedder is None else embedder.revision),
            include_keyword=need_keyword,
            include_vectors=need_vectors,
            deadline_ms=_remaining_ms(deadline),
        )
    except QueryTimeout as exc:
        raise RetrievalTimeout("索引查询超时") from exc

    version = snapshot.index_version
    keyword_raw = _keyword_candidates(snapshot.keyword_rows, terms) if need_keyword else []
    vector_raw = (
        _vector_candidates(snapshot.vector_rows, embedder, query_vector, deadline)  # type: ignore[arg-type]
        if need_vectors
        else []
    )

    # R4：冲突在信号过滤**之前**判定，避免过滤后空集把"冲突"误判成"无资料"。
    conflict = False
    conflict_reason = ""
    if len(signals) >= CONFLICT_MIN_SIGNALS and not looks_like_comparison(normalized):
        raw_all = keyword_raw + vector_raw
        if raw_all and not any(_covers_signals(candidate, signals) for candidate in raw_all):
            conflict = True
            conflict_reason = "多型号/比例信号没有被同一切片同时覆盖"

    # R2：通用兼容性澄清。询问"能不能装 / 通不通用"而命中文本没有接口、零件编号或官方依据时,
    # 不得单方面肯定兼容,必须进入 conflict。不依赖具体型号,也不注入任何型号知识。
    compat_verdict = analyse_compatibility(normalized, _compat_haystack(keyword_raw + vector_raw))
    if compat_verdict.unresolved:
        conflict = True
        if not conflict_reason:
            conflict_reason = compat_verdict.reason

    keyword = _filter_model_signals(keyword_raw, signals)
    vector = _filter_model_signals(vector_raw, signals)

    if engine == "keyword":
        selected = keyword[:top_k]
        for rank, candidate in enumerate(selected, start=1):
            candidate.score = round(candidate.coverage, 4)
            candidate.keyword_score = candidate.score
            candidate.rank_keyword = rank
    elif engine == "vector":
        selected = vector[:top_k]
        for rank, candidate in enumerate(selected, start=1):
            candidate.score = round(candidate.semantic, 6)
            candidate.vector_score = candidate.score
            candidate.rank_vector = rank
    else:
        # 融合只收"有一定信息量"的关键词候选，防止低覆盖率噪声挤掉向量命中。
        strong_keyword = [item for item in keyword if item.coverage >= HYBRID_KEYWORD_MIN]
        selected = _rrf(strong_keyword[:RECALL_POOL], vector[:RECALL_POOL])[:top_k]
    if store.namespace == MODELS_NAMESPACE:
        selected = _models_exact_rerank(selected, normalized, keyword, vector, top_k)

    _check(deadline)
    counter = embedder.count_tokens if embedder is not None and hasattr(embedder, "count_tokens") else text_utils.count_tokens
    hits: list[Hit] = []
    budget = 0
    for candidate in selected:
        excerpt = _excerpt(candidate, terms, MAX_EXCERPT_TOKENS, counter)
        tokens_used = counter(excerpt)
        if hits and budget + tokens_used > MAX_TOTAL_EVIDENCE_TOKENS:
            break
        budget += tokens_used
        hits.append(
            Hit(
                chunk_id=candidate.chunk_id,
                doc_id=candidate.doc_id,
                section=candidate.section,
                excerpt=excerpt,
                source_type=_source_type_for(candidate.source_id),
                source_id=candidate.source_id,
                source_url=candidate.source_url,
                source_updated_at=candidate.source_updated_at,
                score=candidate.score,
                matched_terms=len(terms & set(candidate.tokens.split())),
                keyword_score=candidate.keyword_score,
                vector_score=candidate.vector_score,
                rank_keyword=candidate.rank_keyword,
                rank_vector=candidate.rank_vector,
            )
        )

    elapsed = (time.monotonic() - started) * 1000
    if conflict:
        return RetrievalResult(
            "ok",
            "conflict",
            version,
            hits,
            len(terms),
            elapsed,
            clarify_prompt=compat_verdict.prompt() if compat_verdict.unresolved else "",
            boundary_note=boundary_note,
        )
    if not hits:
        return RetrievalResult(
            "empty", "none", version, [], len(terms), elapsed, boundary_note=boundary_note
        )

    # 权限边界说明已在前面计算（boundary_note），这里只做门限。
    threshold = KEYWORD_SUFFICIENT if sufficient_threshold is None else sufficient_threshold
    # 门限判定用**各自召回列表**，不能用 RRF 选出后的子集：融合结果里可能全是
    # 关键词候选（semantic=0），会误判"无证据"。
    max_coverage = max((candidate.coverage for candidate in keyword), default=0.0)
    max_semantic = max((candidate.semantic for candidate in vector), default=0.0)

    if engine == "keyword":
        sufficient = max_coverage >= threshold
    elif engine == "vector":
        # 低于向量阈值 = 没有证据：返回 empty，而不是把低相关切片当答案。
        if max_semantic < VECTOR_SUFFICIENT_SCORE:
            return RetrievalResult(
                "empty", "none", version, [], len(terms), elapsed, boundary_note=boundary_note
            )
        sufficient = True
    else:
        weak_vector = max_semantic < VECTOR_SUFFICIENT_SCORE
        strong_keyword = max_coverage >= HYBRID_KEYWORD_OVERRIDE
        if weak_vector and not strong_keyword:
            # docs/models 的日文名走 BGE-small-zh 时余弦天然偏低（实测 0.41）；
            # 阈值保持冻结值不变，但对假名查询返回候选并显式标 insufficient，
            # 不把"低置信但仍是正确型号"误判成 empty。docs/help 不走这个分支。
            if (
                store.namespace == MODELS_NAMESPACE
                and hits
                and text_utils.contains_kana(normalized)
            ):
                return RetrievalResult(
                    "ok",
                    "insufficient",
                    version,
                    hits,
                    len(terms),
                    elapsed,
                    boundary_note=boundary_note,
                )
            return RetrievalResult(
                "empty", "none", version, [], len(terms), elapsed, boundary_note=boundary_note
            )
        sufficient = True
    if sufficient and request_intent.wants_actual_data:
        # G13 整改：降级而非拒答——仍返回相关规则片段，但明确说明无法提供具体数据。
        return RetrievalResult(
            "ok",
            "insufficient",
            version,
            hits,
            len(terms),
            elapsed,
            boundary_note=boundary_note,
        )
    # R3：其余返回路径（原本就 insufficient）同样携带边界说明，保持结构向后兼容。
    return RetrievalResult(
        "ok",
        "sufficient" if sufficient else "insufficient",
        version,
        hits,
        len(terms),
        elapsed,
        boundary_note=boundary_note,
    )


def raw_top_semantics(store: Store, embedder: Embedder, queries: list[str]) -> list[float]:
    """只给 calibrate 用：返回每个查询的最高余弦（不做门限、不截断）。"""
    values: list[float] = []
    for query in queries:
        normalized = text_utils.normalize_query(query)
        vector = validate_vector(embedder.embed_query(normalized), embedder.dim)
        snapshot = store.hybrid_snapshot(
            [], 5, model_revision=embedder.revision, include_keyword=False, include_vectors=True
        )
        if not snapshot.vector_rows:
            values.append(0.0)
            continue
        matrix = np.empty((len(snapshot.vector_rows), embedder.dim), dtype=np.float32)
        for index, row in enumerate(snapshot.vector_rows):
            matrix[index] = validate_vector(np.frombuffer(row["vec"], dtype=np.float32), embedder.dim)
        scores = cosine_scores(matrix, vector)
        values.append(float(scores.max()))
    return values
