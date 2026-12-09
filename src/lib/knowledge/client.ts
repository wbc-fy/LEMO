import "server-only";

import { isKnowledgeActive, type KnowledgeConfig } from "./config";
import type { EvidenceStatus, KnowledgeHit, KnowledgeOutcome, KnowledgeResponse } from "./types";

/**
 * 知识服务客户端（P2-B）。
 *
 * 设计约束：
 * - **失败不抛**：一律返回 `KnowledgeOutcome`，让 Agent 主链路把"没有证据"当作正常情况；
 * - **不重试**：超时/503 直接返回失败，避免排队放大（P2-F）；
 * - **不直连浏览器**：本模块 `server-only`，只在服务端调用；
 * - **单轮至多一次**：调用方传入 `hasRetrieved` 守卫（见 `createTurnGuard`），本模块二次防御；
 * - **版本校验**：响应 `index_version` 必须与期望一致，否则视为不可信（index_mismatch）。
 */

const ALLOWED_STATUSES = new Set(["ok", "empty"]);
const ALLOWED_EVIDENCE = new Set(["sufficient", "insufficient", "conflict", "none"]);

export type RetrieveOptions = {
  config: KnowledgeConfig;
  query: string;
  /** 期望的索引版本；不匹配则丢弃结果 */
  expectedIndexVersion?: string | null;
  /** 取消信号：用户取消/请求超时 */
  signal?: AbortSignal;
  /** 单轮去重守卫：同一轮已检索过则不再发起 */
  hasRetrieved?: () => boolean;
  markRetrieved?: () => void;
  /** 测试注入点；默认使用全局 fetch */
  fetchImpl?: typeof fetch;
  now?: () => number;
};

/** 单轮守卫：保证"每轮有效提问最多一次检索"。 */
export function createTurnGuard(): { hasRetrieved: () => boolean; markRetrieved: () => void } {
  let used = false;
  return {
    hasRetrieved: () => used,
    markRetrieved: () => {
      used = true;
    },
  };
}

function isHit(value: unknown): value is KnowledgeHit {
  if (typeof value !== "object" || value === null) return false;
  const hit = value as Record<string, unknown>;
  return (
    typeof hit.chunk_id === "string" &&
    typeof hit.doc_id === "string" &&
    typeof hit.section === "string" &&
    typeof hit.excerpt === "string" &&
    typeof hit.source_type === "string" &&
    typeof hit.source_id === "string" &&
    (hit.source_url === null || typeof hit.source_url === "string") &&
    typeof hit.score === "number"
  );
}

/** 严格校验结构；任何不符合就整体丢弃（schema_error）。 */
export function parseKnowledgeResponse(raw: unknown): KnowledgeResponse | null {
  if (typeof raw !== "object" || raw === null) return null;
  const body = raw as Record<string, unknown>;
  if (typeof body.status !== "string" || !ALLOWED_STATUSES.has(body.status)) return null;
  if (typeof body.evidence_status !== "string" || !ALLOWED_EVIDENCE.has(body.evidence_status)) return null;
  if (typeof body.index_version !== "string" || !body.index_version) return null;
  if (!Array.isArray(body.hits) || !body.hits.every(isHit)) return null;
  const optionalString = (value: unknown): string | null =>
    typeof value === "string" && value.length > 0 ? value : null;
  return {
    status: body.status as "ok" | "empty",
    evidence_status: body.evidence_status as EvidenceStatus,
    index_version: body.index_version,
    hits: body.hits as KnowledgeHit[],
    message: optionalString(body.message),
    clarify_prompt: optionalString(body.clarify_prompt),
    boundary_note: optionalString(body.boundary_note),
    request_id: optionalString(body.request_id),
  };
}

export async function retrieveKnowledge(opts: RetrieveOptions): Promise<KnowledgeOutcome> {
  const { config, query } = opts;
  const now = opts.now ?? (() => Date.now());
  const startedAt = now();

  if (!isKnowledgeActive(config) || config.mode === "off" || !config.baseUrl) {
    return { kind: "skipped", reason: "disabled" };
  }
  const text = (query ?? "").trim();
  if (!text) return { kind: "skipped", reason: "empty_query" };
  // 本模块的二次防御：调用方忘了用守卫也不会触发第二次请求
  if (opts.hasRetrieved?.()) {
    return { kind: "skipped", reason: "already_retrieved" };
  }
  opts.markRetrieved?.();

  const mode = config.mode;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const response = await fetchImpl(`${config.baseUrl}/v1/retrieve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: text, top_k: config.topK }),
      signal: controller.signal,
      // 服务端内部调用：不跟随重定向、不带凭据
      redirect: "error",
    });

    if (response.status === 503) {
      return {
        kind: "failed",
        mode,
        reason: "unavailable",
        status: 503,
        elapsedMs: now() - startedAt,
      };
    }
    if (!response.ok) {
      return {
        kind: "failed",
        mode,
        reason: "http_error",
        status: response.status,
        elapsedMs: now() - startedAt,
      };
    }

    const raw = (await response.json().catch(() => null)) as unknown;
    const parsed = parseKnowledgeResponse(raw);
    if (!parsed) {
      return { kind: "failed", mode, reason: "schema_error", elapsedMs: now() - startedAt };
    }
    if (opts.expectedIndexVersion && parsed.index_version !== opts.expectedIndexVersion) {
      return {
        kind: "failed",
        mode,
        reason: "index_mismatch",
        detail: `${parsed.index_version} != ${opts.expectedIndexVersion}`,
        elapsedMs: now() - startedAt,
      };
    }
    return { kind: "ok", mode, response: parsed, elapsedMs: now() - startedAt };
  } catch (error) {
    const aborted = controller.signal.aborted;
    const userCancelled = opts.signal?.aborted ?? false;
    const timedOut = aborted && !userCancelled;
    return {
      kind: "failed",
      mode,
      reason: userCancelled ? "aborted" : timedOut ? "timeout" : "unavailable",
      detail: error instanceof Error ? error.message : String(error),
      elapsedMs: now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
