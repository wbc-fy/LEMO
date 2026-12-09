import "server-only";

import { MAX_BODY_BYTES, parseKnowledgeBody } from "./contracts";
import { isKnowledgeActive, type KnowledgeConfig } from "./config";
import type { EvidenceStatus, KnowledgeHit, KnowledgeOutcome, KnowledgeResponse } from "./types";

/**
 * 知识服务客户端（P2-B，R1–R5 整改版）。
 *
 * 契约要点：
 * - **失败不抛**：一律返回 `KnowledgeOutcome`，Agent 主链路把"没有证据"当作正常情况；
 * - **不重试**：超时/503 直接返回失败（P2-F），避免排队放大；
 * - **单轮至多一次**：`guard` 是**必填**契约，首次 await 前同步占位；
 * - **版本必须核对**：`expectedIndexVersion` 必填，缺失即 `index_unverified`（不允许静默放行）；
 * - **取消优先**：入口若已取消则零网络调用；超时/取消后不接受迟到响应；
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

  // 1) 未启用 / 模式为 off：零网络调用
  if (!isKnowledgeActive(config) || mode === "off" || !config.baseUrl) {
    return { kind: "skipped", reason: "disabled" };
  }
  // 2) 已取消：零网络调用
  if (opts.signal?.aborted) {
    return { kind: "failed", mode, reason: "aborted", elapsedMs: now() - startedAt };
  }
  // 3) 版本未提供：不允许静默放行
  const expected = (opts.expectedIndexVersion ?? "").trim();
  if (!expected) {
    return { kind: "failed", mode, reason: "index_unverified", elapsedMs: now() - startedAt };
  }
  const text = (opts.query ?? "").trim();
  if (!text) return { kind: "skipped", reason: "empty_query" };
  // 4) 超长查询：结构化跳过，不静默截断
  if (text.length > MAX_QUERY_CHARS) {
    return { kind: "skipped", reason: "query_too_long" };
  }
  // 5) 单轮守卫：首次 await 之前同步占位（并发调用也只有一次网络请求）
  if (guard.hasRetrieved()) return { kind: "skipped", reason: "already_retrieved" };
  guard.markRetrieved();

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
      redirect: "error",
    });

    if (response.status === 503) {
      await discard(response);
      return { kind: "failed", mode, reason: "unavailable", status: 503, elapsedMs: now() - startedAt };
    }
    if (!response.ok) {
      await discard(response);
      return { kind: "failed", mode, reason: "http_error", status: response.status, elapsedMs: now() - startedAt };
    }

    // 6) 读响应体也要受同一个超时/取消预算约束（R1：不吞 AbortError）
    const bodyText = await readBodyWithBudget(response, controller.signal);
    // 7) 迟到响应一律丢弃：已超时/已取消时不再解析、不再返回证据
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

/** 主动丢弃响应体，避免连接与内存被未消费的流占住。 */
async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    /* 已经消费或已关闭 */
  }
}

/**
 * 在预算内读取响应体：
 * - 逐块累加并在超过上限时停止读取（`body_too_large`）；
 * - 超时/取消时抛出，由上层区分 timeout 与 aborted；
 * - AbortError **不被吞掉**（此前 `.catch(() => null)` 会把它误判成 schema_error）。
 */
async function readBodyWithBudget(response: Response, signal: AbortSignal): Promise<string> {
  const body = response.body;
  if (!body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new BodyTooLargeError();
    return text;
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) throw new BodyTooLargeError();
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    // 无论正常结束、超时还是超限，都释放读锁并取消流
    try {
      reader.releaseLock();
    } catch {
      /* ignore */
    }
    if (signal.aborted) {
      try {
        await body.cancel();
      } catch {
        /* ignore */
      }
    }
  }
}

export class BodyTooLargeError extends Error {
  constructor() {
    super("响应体超过上限");
    this.name = "BodyTooLargeError";
  }
}
