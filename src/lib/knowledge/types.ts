import "server-only";

import type { KnowledgeSourceType } from "./source-types";

/**
 * 知识服务契约（与 services/knowledge/knowledge/contracts.py 对应）。
 * 运行时可校验版本见 `contracts.ts`（zod schema），这里只保留类型。
 */

export type EvidenceStatus = "sufficient" | "insufficient" | "conflict" | "none";

/**
 * 命中结构：**只含已在 contracts.ts 中声明并校验的字段**。
 * `source_url` 仅作透传原值，**不得**直接渲染成链接——最终链接由服务端来源映射生成（P2-D）。
 */
export type KnowledgeHit = {
  chunk_id: string;
  doc_id: string;
  section: string;
  excerpt: string;
  source_type: KnowledgeSourceType;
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
      reason: "disabled" | "already_retrieved" | "empty_query" | "query_too_long";
    }
  | {
      kind: "failed";
      mode: "shadow" | "answer";
      reason:
        | "timeout"
        | "aborted"
        | "unavailable"
        | "http_error"
        | "schema_error"
        | "semantic_error"
        | "body_too_large"
        | "index_unverified"
        | "index_mismatch";
      status?: number;
      detail?: string;
      elapsedMs: number;
    };

/** 证据块（P2-D 注入用）：编号与文本由服务端生成，不来自模型。 */
export type EvidenceItem = {
  marker: string;
  section: string;
  sourceId: string;
  excerpt: string;
};
