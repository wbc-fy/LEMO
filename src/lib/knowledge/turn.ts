import "server-only";

import type { KnowledgeConfig } from "./config";
import { createHealthChecker, type HealthChecker, type HealthVerdict } from "./health";
import { createTurnGuard, MAX_QUERY_CHARS, retrieveKnowledge, type TurnGuard } from "./client";
import { expandQueryForRetrieval } from "./deterministic";
import type { KnowledgeOutcome } from "./types";

/**
 * P2-C：接入编排（单轮一次、共享预算、缓存复用、失败降级）。
 *
 * 规则来源见审计 §3.1/§3.2：
 * - 只有健康核验通过才检索，`expectedIndexVersion` 必须取自核验快照，**不接受写死常量**；
 * - 健康检查与检索共享同一 1500ms 总预算（同一个 deadline，不叠加）；
 * - 健康缓存按「服务地址 + 预期配置」复用，进程内单例；
 * - 检索 `unavailable` / `index_mismatch` 时按需 `invalidate()`，由 TTL 限流避免风暴；
 * - 任何失败都不抛、不重试、不影响正常聊天。
 */

type RegistryKey = string;

const registry = new Map<RegistryKey, HealthChecker>();

function registryKey(config: KnowledgeConfig): RegistryKey {
  return [config.baseUrl, config.expectation.configSha256, config.expectation.indexVersion, config.expectation.engine].join("|");
}

/** 取得（或创建）按配置复用的健康检查器；**不在每轮请求新建**。 */
export function healthCheckerFor(config: KnowledgeConfig, fetchImpl?: typeof fetch): HealthChecker | null {
  if (!config.baseUrl) return null;
  const key = registryKey(config);
  const existing = registry.get(key);
  if (existing) return existing;
  const created = createHealthChecker({
    baseUrl: config.baseUrl,
    expectation: config.expectation,
    ttlMs: config.healthTtlMs,
    timeoutMs: config.timeoutMs,
    fetchImpl,
  });
  registry.set(key, created);
  return created;
}

/** 测试用：清空注册表，避免跨用例串味。 */
export function resetHealthRegistry(): void {
  registry.clear();
}

export type KnowledgeTurnOptions = {
  config: KnowledgeConfig;
  query: string;
  signal?: AbortSignal;
  /** 本轮预算（毫秒）：健康 + 检索共用，默认取 config.timeoutMs */
  budgetMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

export type KnowledgeTurnResult = {
  outcome: KnowledgeOutcome;
  /** 是否可用于注入（仅 answer 且拿到合法证据） */
  injectable: boolean;
  /** 健康核验结论 */
  health: "ok" | "skipped" | Exclude<HealthVerdict, { ok: true }>["reason"];
  /** 本轮健康核验是否命中缓存 */
  healthCached: boolean;
  /** 本轮健康核验网络调用数（缓存命中为 0） */
  healthNetworkCalls: number;
  /** 健康核验耗时（ms） */
  healthMs: number;
  /** 检索耗时（ms）；未发起检索为 0 */
  retrievalMs: number;
  elapsedMs: number;
  guard: TurnGuard;
};

/**
 * 一次检索回合：健康 → 检索。**每个用户请求调用且仅调用一次**。
 * off 模式在调用方就该短路（这里再兜一层：直接返回 skipped，零网络）。
 */
export async function runKnowledgeTurn(options: KnowledgeTurnOptions): Promise<KnowledgeTurnResult> {
  const { config } = options;
  const guard = createTurnGuard();
  const startedAt = (options.now ?? Date.now)();

  if (!config.enabled || config.mode === "off" || !config.baseUrl) {
    return { outcome: { kind: "skipped", reason: "disabled" }, injectable: false, health: "skipped", healthCached: false, healthNetworkCalls: 0, healthMs: 0, retrievalMs: 0, elapsedMs: 0, guard };
  }

  // R6：空白、超长、已取消的请求在**健康请求之前**直接跳过，省掉一次网络
  const query = (options.query ?? "").trim();
  if (!query) {
    return { outcome: { kind: "skipped", reason: "empty_query" }, injectable: false, health: "skipped", healthCached: false, healthNetworkCalls: 0, healthMs: 0, retrievalMs: 0, elapsedMs: 0, guard };
  }
  if (query.length > MAX_QUERY_CHARS) {
    return { outcome: { kind: "skipped", reason: "query_too_long" }, injectable: false, health: "skipped", healthCached: false, healthNetworkCalls: 0, healthMs: 0, retrievalMs: 0, elapsedMs: 0, guard };
  }
  if (options.signal?.aborted) {
    return {
      outcome: { kind: "failed", mode: config.mode, reason: "aborted", elapsedMs: 0 },
      injectable: false,
      health: "skipped",
      healthCached: false,
      healthNetworkCalls: 0,
      healthMs: 0,
      retrievalMs: 0,
      elapsedMs: 0,
      guard,
    };
  }

  const budgetMs = Math.max(1, options.budgetMs ?? config.timeoutMs);
  const deadline = startedAt + budgetMs;
  const remaining = () => deadline - (options.now ?? Date.now)();
  const deadlineSignal = AbortSignal.timeout(budgetMs);
  const signal = options.signal ? AbortSignal.any([options.signal, deadlineSignal]) : deadlineSignal;

  // 1) 健康核验（缓存命中则零网络）
  const checker = healthCheckerFor(config, options.fetchImpl);
  if (!checker) {
    return { outcome: { kind: "skipped", reason: "disabled" }, injectable: false, health: "skipped", healthCached: false, healthNetworkCalls: 0, healthMs: 0, retrievalMs: 0, elapsedMs: 0, guard };
  }
  const healthStartedAt = (options.now ?? Date.now)();
  const health = await checker.check(signal);
  const healthMs = (options.now ?? Date.now)() - healthStartedAt;
  /* 共享健康检查只由真正发起网络的那一个调用方计 1 次；加入 inflight 的调用方计 0。 */
  const healthNetworkCalls = health.networkCalls ?? 0;
  const healthCached = health.cached === true;
  if (!health.ok) {
    return {
      outcome: { kind: "failed", mode: config.mode, reason: "unavailable", detail: health.reason, elapsedMs: (options.now ?? Date.now)() - startedAt },
      injectable: false,
      health: health.reason,
      healthCached,
      healthNetworkCalls,
      healthMs,
      retrievalMs: 0,
      elapsedMs: (options.now ?? Date.now)() - startedAt,
      guard,
    };
  }

  // 2) 预算已耗尽：不再检索（共享预算，不叠加）
  if (remaining() <= 0) {
    return {
      outcome: { kind: "failed", mode: config.mode, reason: "timeout", elapsedMs: (options.now ?? Date.now)() - startedAt },
      injectable: false,
      health: "ok",
      healthCached,
      healthNetworkCalls,
      healthMs,
      retrievalMs: 0,
      elapsedMs: (options.now ?? Date.now)() - startedAt,
      guard,
    };
  }

  // 3) 检索：版本取自核验快照
  /* 检索扩展只作用于发给知识服务的 query；调用方拿到的 query、提示词与落库仍是原问题。 */
  const outcome = await retrieveKnowledge({
    config,
    query: expandQueryForRetrieval(query),
    expectedIndexVersion: health.snapshot.indexVersion ?? "",
    guard,
    signal,
    fetchImpl: options.fetchImpl,
    now: options.now,
  });

  // 4) 失败按需失效缓存（TTL 限流避免风暴）
  if (outcome.kind === "failed" && (outcome.reason === "unavailable" || outcome.reason === "index_mismatch")) {
    // 失败驱动：进入有界冷却，避免连续 503/版本不符时反复重检
    checker.invalidate({ cooldownMs: 5_000 });
  }

  const injectable = config.mode === "answer" && outcome.kind === "ok" && outcome.response.hits.length > 0;
  return {
    outcome,
    injectable,
    health: "ok",
    healthCached,
    healthNetworkCalls,
    healthMs,
    retrievalMs: "elapsedMs" in outcome ? outcome.elapsedMs : 0,
    elapsedMs: (options.now ?? Date.now)() - startedAt,
    guard,
  };
}
