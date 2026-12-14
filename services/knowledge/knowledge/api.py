"""FastAPI 入口：只读检索 + 健康检查；不写业务库、不调模型、不开放公网。

复审 R7/R11/R12：
- product_ids 暂不支持非空条件 → 400（明确拒绝，不静默忽略）。
- sufficient 是检索启发式状态，响应里保留 message 说明；P2 不得仅据此放行。
- 检索有内部超时预算，超时返回 503 error，而不是把半截结果当完整证据。

2026-12-15 双知识库（help + models）：
- 一个进程最多打开两个 Store（主库 + 可选第二库），**BGE 只加载一次**，
  同一个 Embedder 实例传给两个库的检索（2C2G 下模型内存只有一份）。
- `POST /v1/retrieve` 的 `domain` 与库的 namespace 绑定：help↔docs/help、
  models↔docs/models；请求了未配置的库 → 400（跨库复用一律拒绝）。
- `/healthz` 顶层字段仍指主库（向后兼容）；第二库放在 `secondary` 对象里。
- 第二库打开失败/文件缺失只降级第二库（secondary=null + WARNING），主库继续服务。
"""

from __future__ import annotations

import logging
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException

from .config import (
    DEFAULT_DB_PATH,
    DEFAULT_ENGINE,
    DEFAULT_SECONDARY_NAMESPACE,
    DEFAULT_TOP_K,
    DOMAIN_NAMESPACES,
    FORMAT_VERSION,
    FORMAL_NAMESPACES,
    FORMAL_NAMESPACE,
    SECONDARY_DB_ENV,
    SECONDARY_NAMESPACE_ENV,
)
from .contracts import HealthResponse, HitOut, RetrieveRequest, RetrieveResponse, SecondaryHealth
from . import config_guard, frozen
from .embedding import Embedder, EmbeddingError, HashEmbedder, load_embedder
from .lexical import RetrievalTimeout
from .retrieval import retrieve_engine
from .store import IndexUnavailable, Store

logger = logging.getLogger("lemo.knowledge")

MESSAGES = {
    "conflict": "查询涉及多个型号或比例，需要先确认具体型号",
    "insufficient": "知识库暂无足够依据",
    "none": "没有找到相关资料",
    "sufficient": "检索到相关帮助条目（检索状态，不代表事实已核验）",
}


def _secondary_settings(
    db_path: Path | str | None, namespace: str | None
) -> tuple[Path, str] | None:
    """解析第二库配置：DB 为空 = 关闭；namespace 为空时按 docs/models 解释。"""
    raw_db = db_path if db_path is not None else os.getenv(SECONDARY_DB_ENV, "")
    raw_namespace = (
        namespace if namespace is not None else os.getenv(SECONDARY_NAMESPACE_ENV, "")
    )
    db_text = str(raw_db).strip()
    if not db_text:
        return None
    namespace_text = str(raw_namespace).strip() or DEFAULT_SECONDARY_NAMESPACE
    return Path(db_text), namespace_text


def _identity_fields(
    store: Store,
    *,
    retrieval_config_sha256: str,
    retrieval_config_frozen: bool,
    engine_name: str,
) -> dict[str, object]:
    """两个库共用的索引身份字段（顶层与 secondary 复用同一口径）。"""
    stats = store.stats()
    auth = store.auth_status()
    vectors = (
        store.vector_stats(store.model_revision)
        if store.model_revision not in {"", "none"}
        else {"vectors": 0, "dim": 0}
    )
    healthy = stats["docs"] == 0 or auth["health"] == "ok"
    return {
        "status": "ok" if healthy else "degraded",
        "index_version": store.index_version(),
        "docs": stats["docs"],
        "chunks": stats["chunks"],
        "namespace": store.namespace,
        "mode": store.mode,
        "model_revision": store.model_revision,
        "auth_health": auth["health"],
        "vectors": vectors["vectors"],
        "model_dim": vectors["dim"],
        "retrieval_config_sha256": retrieval_config_sha256,
        "retrieval_config_frozen": retrieval_config_frozen,
        "retrieval_engine": engine_name,
    }


def create_app(
    db_path: Path | str | None = None,
    *,
    mode: str | None = None,
    namespace: str | None = None,
    embedder: Embedder | None = None,
    engine: str | None = None,
    secondary_db_path: Path | str | None = None,
    secondary_namespace: str | None = None,
) -> FastAPI:
    resolved = Path(db_path) if db_path is not None else DEFAULT_DB_PATH
    resolved_mode = mode or os.getenv("KNOWLEDGE_MODE", "formal")
    resolved_namespace = namespace or os.getenv("KNOWLEDGE_NAMESPACE", FORMAL_NAMESPACE)
    # 模型只加载一次：两个库共用同一个实例（2C2G 下 ONNX 会话/权重不能复制）。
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

    # 第二库（可选）：打开失败只降级这一库，绝不影响主库启动。
    secondary_store: Store | None = None
    settings = _secondary_settings(secondary_db_path, secondary_namespace)
    if settings is not None:
        secondary_db, secondary_ns = settings
        if secondary_ns == resolved_namespace:
            logger.warning(
                "二级知识库 namespace 与主库相同（%s），已忽略二级库", secondary_ns
            )
        elif str(secondary_db) != ":memory:" and not secondary_db.exists():
            logger.warning(
                "二级知识库数据库不存在：%s，已忽略二级库（主库继续服务）", secondary_db
            )
        else:
            candidate: Store | None = None
            try:
                candidate = Store(
                    secondary_db,
                    mode=resolved_mode,
                    namespace=secondary_ns,
                    model_revision=model_revision,
                )
                if embedder is not None:
                    candidate.assert_vector_consistency(embedder.dim, embedder.revision)
                secondary_store = candidate
            except Exception as exc:  # noqa: BLE001 - 第二库任何失败都不得拖垮主库
                if candidate is not None:
                    candidate.close()
                logger.warning(
                    "二级知识库打开失败：%s，已忽略二级库（主库继续服务）", exc
                )

    # domain 绑定：只登记 namespace → Store；同一 namespace 不允许出现两次。
    stores_by_namespace: dict[str, Store] = {store.namespace: store}
    if secondary_store is not None:
        stores_by_namespace[secondary_store.namespace] = secondary_store

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        store.close()
        if secondary_store is not None:
            secondary_store.close()

    app = FastAPI(title="LEMO Knowledge Service", version="0.1.0", lifespan=lifespan)
    app.state.store = store
    app.state.secondary_store = secondary_store
    app.state.started_at = time.time()

    @app.get("/healthz", response_model=HealthResponse)
    def healthz() -> HealthResponse:
        primary = _identity_fields(
            store,
            retrieval_config_sha256=actual_config["retrieval_config_sha256"],
            retrieval_config_frozen=frozen_match,
            engine_name=engine_name,
        )
        auth = store.auth_status()
        vectors = (
            store.vector_stats(store.model_revision)
            if store.model_revision not in {"", "none"}
            else {"vectors": 0, "dim": 0}
        )
        secondary: SecondaryHealth | None = None
        if secondary_store is not None:
            # 第二库的 status 独立计算：它降级不能把主库一起判成 degraded，
            # 否则 Next 侧的健康核验会连带拒用 help。
            secondary = SecondaryHealth(
                **_identity_fields(
                    secondary_store,
                    retrieval_config_sha256=actual_config["retrieval_config_sha256"],
                    retrieval_config_frozen=frozen_match,
                    engine_name=engine_name,
                )
            )
        return HealthResponse(
            status=primary["status"],  # type: ignore[arg-type]
            index_version=primary["index_version"],  # type: ignore[arg-type]
            docs=primary["docs"],  # type: ignore[arg-type]
            chunks=primary["chunks"],  # type: ignore[arg-type]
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
            secondary=secondary,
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

        target_store = store
        # domain 与 namespace 绑定只在正式命名空间生效；diagnostic/fixture 的
        # 单库历史行为（任意合法 domain 都打当前库）保持不变。
        if payload.domain in DOMAIN_NAMESPACES and store.namespace in FORMAL_NAMESPACES:
            expected_namespace = DOMAIN_NAMESPACES[payload.domain]
            resolved_store = stores_by_namespace.get(expected_namespace)
            if resolved_store is None:
                raise HTTPException(
                    status_code=400,
                    detail=f"domain={payload.domain} 的知识库未配置（跨库请求被拒绝）",
                )
            target_store = resolved_store

        top_k = payload.top_k or DEFAULT_TOP_K
        try:
            result = retrieve_engine(
                target_store,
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
