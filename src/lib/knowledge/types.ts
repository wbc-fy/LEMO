import "server-only";

/** 知识服务契约（与 services/knowledge/knowledge/contracts.py 对应，只声明用到的字段）。 */

export type EvidenceStatus = "sufficient" | "insufficient" | "conflict" | "none";

export type KnowledgeHit = {
  chunk_id: string;
  doc_id: string;
  section: string;
  excerpt: string;
  source_type: string;
  source_id: string;
  source_url: string | null;
  source_updated_at: string | null;
  score: number;
  matched_terms: number;
  keyword_score: number | null;
  vector_score: number | null;
  rank_keyword: number | null;
  rank_vector: number | null;
};

export type KnowledgeResponse = {
  status: "ok" | "empty";
  evidence_status: EvidenceStatus;
  index_version: string;
  hits: KnowledgeHit[];
  message: string | null;
  clarify_prompt: string | null;
  boundary_note: string | null;
  request_id: string | null;
};

/** 检索结果（面向 Agent 的视图）：失败也返回对象，不抛异常。 */
export type KnowledgeOutcome =
  | {
      kind: "ok";
      mode: "shadow" | "answer";
      response: KnowledgeResponse;
      elapsedMs: number;
    }
  | {
      kind: "skipped";
      /** off / 未启用 / 本轮已检索过 */
      reason: "disabled" | "already_retrieved" | "empty_query";
    }
  | {
      kind: "failed";
      mode: "shadow" | "answer";
      /** 结构化失败原因，便于指标与日志；不影响主链路 */
      reason: "timeout" | "unavailable" | "aborted" | "schema_error" | "index_mismatch" | "http_error";
      status?: number;
      detail?: string;
      elapsedMs: number;
    };

/** 证据块（P2-D 注入用）：编号与文本由服务端生成，不来自模型。 */
export type EvidenceItem = {
  marker: string;
  section: string;
  sourceId: string;
  sourceUrl: string | null;
  excerpt: string;
};
