"""HTTP 契约（P1-A 冻结）。改字段 = 改 P2 依赖，必须走评审。"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Status = Literal["ok", "empty", "error"]
EvidenceStatus = Literal["sufficient", "insufficient", "conflict", "none"]


class RetrieveRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    domain: str | None = Field(default=None, max_length=40)
    product_ids: list[str] = Field(default_factory=list, max_length=10)
    top_k: int = Field(default=5, ge=1, le=10)
    request_id: str | None = Field(default=None, max_length=64)


class HitOut(BaseModel):
    chunk_id: str
    doc_id: str
    section: str
    excerpt: str
    source_type: str
    source_id: str
    source_url: str | None = None
    source_updated_at: str | None = None
    score: float
    matched_terms: int
    # S1：融合时保留两路原始评分，避免 RRF 把覆盖率/余弦信息吃掉。
    keyword_score: float | None = None
    vector_score: float | None = None
    rank_keyword: int | None = None
    rank_vector: int | None = None


class RetrieveResponse(BaseModel):
    status: Status
    evidence_status: EvidenceStatus
    index_version: str
    hits: list[HitOut] = Field(default_factory=list)
    message: str | None = None
    clarify_prompt: str | None = None
    boundary_note: str | None = None
    request_id: str | None = None


class SecondaryHealth(BaseModel):
    """第二库健康快照（只描述该库自己的索引身份，不改变顶层字段语义）。"""

    status: Literal["ok", "degraded"]
    index_version: str
    docs: int
    chunks: int
    namespace: str
    mode: str
    model_revision: str
    auth_health: str
    vectors: int
    model_dim: int
    retrieval_config_sha256: str
    retrieval_config_frozen: bool
    retrieval_engine: str


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    index_version: str
    docs: int
    chunks: int
    model_revision: str
    format: str
    mode: str
    namespace: str
    auth_health: str
    auth_checked_at: str
    auth_reason: str
    vectors: int
    model_dim: int
    retrieval_config_version: str
    retrieval_config_sha256: str
    retrieval_config_frozen: bool
    retrieval_engine: str
    uptime_s: int
    # 2026-12-15 双知识库：字段形状向后兼容——上面全部字段仍指主库，
    # 第二库只在启用时以独立对象出现；关闭时为 null（旧客户端忽略即可）。
    secondary: SecondaryHealth | None = None
