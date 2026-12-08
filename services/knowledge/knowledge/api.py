"""FastAPI 入口：只读检索 + 健康检查；不写业务库、不调模型、不开放公网。"""

from __future__ import annotations

import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException

from .config import DEFAULT_DB_PATH, DEFAULT_TOP_K, FORMAT_VERSION, MODEL_REVISION
from .contracts import HealthResponse, HitOut, RetrieveRequest, RetrieveResponse
from .lexical import retrieve as run_retrieve
from .store import Store

MESSAGES = {
    "conflict": "查询涉及多个型号或比例，需要先确认具体型号",
    "insufficient": "知识库暂无足够依据",
    "none": "没有找到相关资料",
}


def create_app(db_path: Path | str | None = None) -> FastAPI:
    resolved = Path(db_path) if db_path is not None else DEFAULT_DB_PATH
    store = Store(resolved)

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
        return HealthResponse(
            status="ok",
            index_version=store.index_version(),
            docs=stats["docs"],
            chunks=stats["chunks"],
            model_revision=MODEL_REVISION,
            format=FORMAT_VERSION,
            uptime_s=int(time.time() - app.state.started_at),
        )

    @app.post("/v1/retrieve", response_model=RetrieveResponse)
    def retrieve(payload: RetrieveRequest) -> RetrieveResponse:
        query = payload.query.strip()
        if not query:
            raise HTTPException(status_code=400, detail="查询不能为空")
        if payload.domain not in (None, "help"):
            raise HTTPException(status_code=400, detail="domain 只支持 help")
        top_k = payload.top_k or DEFAULT_TOP_K
        result = run_retrieve(store, query, top_k)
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
                )
                for hit in result.hits
            ],
            message=MESSAGES.get(result.evidence_status),
            request_id=payload.request_id,
        )

    return app
