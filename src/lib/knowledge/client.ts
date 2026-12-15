import "server-only";

import { BodyTooLargeError, discardBody, readBodyWithBudget } from "./http";
import { isKnowledgeActive, type KnowledgeConfig } from "./config";
import type { EvidenceStatus, KnowledgeHit, KnowledgeOutcome, KnowledgeResponse } from "./types";
import { parseKnowledgeBody } from "./contracts";

/**
 * 知识服务客户端（P2-B，R1–R5 + S1 整改版）。
 *
 * 契约要点：
 * - **失败不抛**：一律返回 `KnowledgeOutcome`，Agent 主链路把"没有证据"当作正常情况；
 * - **不重试**：超时/503 直接返回失败（P2-F），避免排队放大；
 * - **单轮至多一次**：`guard` 是**必填**契约，首次 await 前同步占位；
 * - **版本必须核对**：`expectedIndexVersion` 必填，缺失即 `index_unverified`；
 * - **取消优先**：入口若已取消则零网络调用；超时/取消后不接受迟到响应；
 * - **超限即断**：响应体超过 256KB 立即停止读取并取消流，映射 `body_too_large`；
 * - **不信任 source_url**：字段原样带出但标注，最终链接由服务端来源映射生成（P2-D）。
 */

/** Query 长度上限：与 Python 服务 `Query.text` 的 500 字符契约一致。 */
export const MAX_QUERY_CHARS = 500;

export type TurnGuard = {
  hasRetrieved(): boolean;
  markRetrieved(): void;
};

export type RetrieveOptions = {
  config: KnowledgeConfig;
  query: string;
  /**
   * 双知识库路由：指定目标库的 domain。**只有 models 路由才传**；
   * help 路由保持旧请求体 `{query, top_k}` 逐字节不变（零行为差异）。
   */
  domain?: "help" | "models";
  /** 必须由健康核验得到的预期索引版本；缺失视为不可用 */
  expectedIndexVersion: string;
  /** 单轮守卫（必填）：同一轮最多一次有效检索 */
  guard: TurnGuard;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

export function createTurnGuard(): TurnGuard {
  let used = false;
  return {
    hasRetrieved: () => used,
    markRetrieved: () => {
      used = true;
    },
  };
}

function toResponse(payload: {
  status: "ok" | "empty";
  evidence_status: EvidenceStatus;
  index_version: string;
  hits: KnowledgeHit[];
  message: string | null;
  clarify_prompt: string | null;
  boundary_note: string | null;
  request_id: string | null;
}): KnowledgeResponse {
  return {
    status: payload.status,
    evidence_status: payload.evidence_status,
    index_version: payload.index_version,
    hits: payload.hits,
    message: payload.message,
    clarify_prompt: payload.clarify_prompt,
    boundary_note: payload.boundary_note,
    request_id: payload.request_id,
  };
}

export async function retrieveKnowledge(opts: RetrieveOptions): Promise<KnowledgeOutcome> {
  const { config, guard } = opts;
  const now = opts.now ?? (() => Date.now());
  const startedAt = now();
  const mode = config.mode === "off" ? "off" : config.mode;

  if (!isKnowledgeActive(config) || mode === "off" || !config.baseUrl) {
    return { kind: "skipped", reason: "disabled" };
  }
  if (opts.signal?.aborted) {
    return { kind: "failed", mode, reason: "aborted", elapsedMs: now() - startedAt };
  }
  const expected = (opts.expectedIndexVersion ?? "").trim();
  if (!expected) {
    return { kind: "failed", mode, reason: "index_unverified", elapsedMs: now() - startedAt };
  }
  const text = (opts.query ?? "").trim();
  if (!text) return { kind: "skipped", reason: "empty_query" };
  if (text.length > MAX_QUERY_CHARS) return { kind: "skipped", reason: "query_too_long" };
  if (guard.hasRetrieved()) return { kind: "skipped", reason: "already_retrieved" };
  guard.markRetrieved();

  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const body: Record<string, unknown> = { query: text, top_k: config.topK };
    if (opts.domain) body.domain = opts.domain;
    const response = await fetchImpl(`${config.baseUrl}/v1/retrieve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: "error",
    });

    if (response.status === 503) {
      // T2：非 200 统一走非阻塞 discardBody，绝不因清理响应体延长调用预算
      discardBody(response);
      return { kind: "failed", mode, reason: "unavailable", status: 503, elapsedMs: now() - startedAt };
    }
    if (!response.ok) {
      discardBody(response);
      return { kind: "failed", mode, reason: "http_error", status: response.status, elapsedMs: now() - startedAt };
    }

    let bodyText: string;
    try {
      bodyText = await readBodyWithBudget(response, { signal: controller.signal });
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        // S1：超限与"单个 excerpt 字段超长"是两回事，必须分开映射
        return { kind: "failed", mode, reason: "body_too_large", elapsedMs: now() - startedAt };
      }
      throw error;
    }

    if (controller.signal.aborted || opts.signal?.aborted) {
      return {
        kind: "failed",
        mode,
        reason: opts.signal?.aborted ? "aborted" : "timeout",
        elapsedMs: now() - startedAt,
      };
    }

    const parsed = parseKnowledgeBody(bodyText, config.topK);
    if (!parsed.ok) {
      return {
        kind: "failed",
        mode,
        reason: parsed.reason === "body_too_large" ? "body_too_large" : parsed.reason,
        detail: "detail" in parsed ? parsed.detail : undefined,
        elapsedMs: now() - startedAt,
      };
    }
    if (parsed.payload.index_version !== expected) {
      return {
        kind: "failed",
        mode,
        reason: "index_mismatch",
        detail: `${parsed.payload.index_version} != ${expected}`,
        elapsedMs: now() - startedAt,
      };
    }
    return { kind: "ok", mode, response: toResponse(parsed.payload), elapsedMs: now() - startedAt };
  } catch (error) {
    const userCancelled = opts.signal?.aborted ?? false;
    const timedOut = controller.signal.aborted && !userCancelled;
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
