"""FastAPI 入口：只读检索 + 健康检查；不写业务库、不调模型、不开放公网。

复审 R7/R11/R12：
- product_ids 暂不支持非空条件 → 400（明确拒绝，不静默忽略）。
- sufficient 是检索启发式状态，响应里保留 message 说明；P2 不得仅据此放行。
- 检索有内部超时预算，超时返回 503 error，而不是把半截结果当完整证据。
"""

from __future__ import annotations

import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException

from .config import (
    DEFAULT_DB_PATH,
    DEFAULT_ENGINE,
    DEFAULT_TOP_K,
    FORMAT_VERSION,
    FORMAL_NAMESPACE,
)
from .contracts import HealthResponse, HitOut, RetrieveRequest, RetrieveResponse
from . import config_guard, frozen
from .embedding import Embedder, EmbeddingError, HashEmbedder, load_embedder
from .lexical import RetrievalTimeout
from .retrieval import retrieve_engine
from .store import IndexUnavailable, Store

MESSAGES = {
    "conflict": "查询涉及多个型号或比例，需要先确认具体型号",
    "insufficient": "知识库暂无足够依据",
    "none": "没有找到相关资料",
    "sufficient": "检索到相关帮助条目（检索状态，不代表事实已核验）",
}


def create_app(
    db_path: Path | str | None = None,
    *,
    mode: str | None = None,
    namespace: str | None = None,
    embedder: Embedder | None = None,
    engine: str | None = None,
) -> FastAPI:
    resolved = Path(db_path) if db_path is not None else DEFAULT_DB_PATH
    resolved_mode = mode or os.getenv("KNOWLEDGE_MODE", "formal")
    resolved_namespace = namespace or os.getenv("KNOWLEDGE_NAMESPACE", FORMAL_NAMESPACE)
    if embedder is None:
        embedder = load_embedder(
            os.getenv("KNOWLEDGE_EMBEDDER", "none"),
            Path(os.getenv("KNOWLEDGE_MODEL_DIR")) if os.getenv("KNOWLEDGE_MODEL_DIR") else None,
        )
    engine_name = (engine or os.getenv("KNOWLEDGE_ENGINE") or DEFAULT_ENGINE).lower()
    if resolved_mode == "formal" and isinstance(embedder, HashEmbedder):
        raise EmbeddingError("正式模式禁止 HashEmbedder（仅限 fixture/diagnostic）")
    # R1：正式模式在**启动时**校验实际配置与冻结配置（模型 revision / engine / 参数 / 指纹）；
    # 不一致直接拒绝启动，而不是等项目跑完再发现报告参数与运行时参数不是一回事。
    model_revision = "none" if embedder is None else embedder.revision
    if resolved_mode == "formal":
        config_guard.assert_formal_runtime(model_revision=model_revision, engine=engine_name)
    actual_config = config_guard.actual_fingerprint(
        model_revision=model_revision, engine=engine_name
    )
    frozen_match = actual_config["retrieval_config_sha256"] == frozen.config_fingerprint()[
        "retrieval_config_sha256"
    ]
    # 正式服务只接受 formal 模式的库；fixture/diagnostic 库会在这里被拒绝启动（S2）。
    store = Store(
        resolved,
        mode=resolved_mode,
        namespace=resolved_namespace,
        model_revision=model_revision,
    )
    if embedder is not None:
        store.assert_vector_consistency(embedder.dim, embedder.revision)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        store.close()

    app = FastAPI(title="LEMO Knowledge Service", version="0.1.0", lifespan=lifespan)
    app.state.store = store
    app.state.started_at = time.time()

    @app.get("/healthz", response_model=HealthResponse)
    def healthz() -> HealthResponse:
        stats = store.stats()
        auth = store.auth_status()
        vectors = (
            store.vector_stats(store.model_revision)
            if store.model_revision not in {"", "none"}
            else {"vectors": 0, "dim": 0}
        )
        healthy = stats["docs"] == 0 or auth["health"] == "ok"
        return HealthResponse(
            status="ok" if healthy else "degraded",
            index_version=store.index_version(),
            docs=stats["docs"],
            chunks=stats["chunks"],
            model_revision=store.model_revision,
            format=FORMAT_VERSION,
            mode=store.mode,
            namespace=store.namespace,
            auth_health=auth["health"],
            auth_checked_at=auth["checked_at"],
            auth_reason=auth["reason"],
            vectors=vectors["vectors"],
            model_dim=vectors["dim"],
            retrieval_config_version=frozen.RETRIEVAL_CONFIG_VERSION,
            retrieval_config_sha256=actual_config["retrieval_config_sha256"],
            retrieval_config_frozen=frozen_match,
            retrieval_engine=engine_name,
            uptime_s=int(time.time() - app.state.started_at),
        )

    @app.post("/v1/retrieve", response_model=RetrieveResponse)
    def retrieve(payload: RetrieveRequest) -> RetrieveResponse:
        query = payload.query.strip()
        if not query:
            raise HTTPException(status_code=400, detail="查询不能为空")
        if payload.domain not in (None, "help", "models"):
            raise HTTPException(status_code=400, detail="domain 只支持 help / models")
        if payload.product_ids:
            raise HTTPException(status_code=400, detail="product_ids 暂不支持非空条件")
        top_k = payload.top_k or DEFAULT_TOP_K
        try:
            result = retrieve_engine(
                store,
                query,
                top_k,
                embedder=embedder,
                engine=engine_name,
            )
        except RetrievalTimeout:
            raise HTTPException(status_code=503, detail="检索超时，请稍后重试") from None
        except IndexUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except EmbeddingError as exc:
            raise HTTPException(status_code=503, detail=f"向量检索不可用：{exc}") from None
        return RetrieveResponse(
            status=result.status,  # type: ignore[arg-type]
            evidence_status=result.evidence_status,  # type: ignore[arg-type]
            index_version=result.index_version,
            hits=[
                HitOut(
                    chunk_id=hit.chunk_id,
                    doc_id=hit.doc_id,
                    section=hit.section,
                    excerpt=hit.excerpt,
                    source_type=hit.source_type,
                    source_id=hit.source_id,
                    source_url=hit.source_url,
                    source_updated_at=hit.source_updated_at,
                    score=hit.score,
                    matched_terms=hit.matched_terms,
                    keyword_score=hit.keyword_score,
                    vector_score=hit.vector_score,
                    rank_keyword=hit.rank_keyword,
                    rank_vector=hit.rank_vector,
                )
                for hit in result.hits
            ],
            message=MESSAGES.get(result.evidence_status),
            clarify_prompt=result.clarify_prompt or None,
            boundary_note=result.boundary_note or None,
            request_id=payload.request_id,
        )

    return app
