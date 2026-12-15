import "server-only";

import type { KnowledgeConfig } from "./config";
import { createHealthChecker, type HealthChecker, type HealthVerdict } from "./health";
import { createTurnGuard, MAX_QUERY_CHARS, retrieveKnowledge, type TurnGuard } from "./client";
import { deterministicRetrievalQuery, expandQueryForRetrieval } from "./deterministic";
import { resolveKnowledgeRoute, type KnowledgeLibrary, type KnowledgeRoute } from "./intent";
import type { KnowledgeOutcome } from "./types";

/**
 * P2-C：接入编排（单轮一次、共享预算、缓存复用、失败降级）。
 *
 * 规则来源见审计 §3.1/§3.2：
 * - 只有健康核验通过才检索，`expectedIndexVersion` 必须取自核验快照，**不接受写死常量**；
 * - 健康检查与检索共享同一 1500ms 总预算（同一个 deadline，不叠加）；
 * - 健康缓存按「库地址 + 健康段 + 预期配置」复用，进程内单例；
 * - 检索 `unavailable` / `index_mismatch` 时按需 `invalidate()`，由 TTL 限流避免风暴；
 * - 任何失败都不抛、不重试、不影响正常聊天。
 *
 * 2026-12-15 双知识库：
 * - 先用 `resolveKnowledgeRoute()` 做一次**确定性意图路由**（help / models）；
 * - 只对命中意图的库做健康核验 + 检索，**每轮最多一次检索**；
 * - 失败按现有策略降级（off），不跨库重试（避免 2C2G 上双倍放大）。
 */

type RegistryKey = string;

const registry = new Map<RegistryKey, HealthChecker>();

function registryKey(route: KnowledgeRoute): RegistryKey {
  return [
    route.target,
    route.baseUrl,
    route.expectation.configSha256,
    route.expectation.indexVersion,
    route.expectation.engine,
  ].join("|");
}

/** 取得（或创建）按路由复用的健康检查器；**不在每轮请求新建**。 */
export function healthCheckerFor(
  route: KnowledgeRoute,
  options: { ttlMs: number; timeoutMs: number },
  fetchImpl?: typeof fetch,
): HealthChecker {
  const key = registryKey(route);
  const existing = registry.get(key);
  if (existing) return existing;
  const created = createHealthChecker({
    baseUrl: route.baseUrl,
    expectation: route.expectation,
    ttlMs: options.ttlMs,
    timeoutMs: options.timeoutMs,
    target: route.target,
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
  /** 本轮意图路由实际命中的库（help / models） */
  library: KnowledgeLibrary;
  /** 本轮该库核验/返回的 index_version；未通过健康核验为 null */
  indexVersion: string | null;
  /** 另一库的预期 index_version（第二库未配置为 null），用于指标区分两个库 */
  secondaryIndexVersion: string | null;
};

/**
 * 一次检索回合：意图路由 → 健康 → 检索。**每个用户请求调用且仅调用一次**。
 * off 模式在调用方就该短路（这里再兜一层：直接返回 skipped，零网络）。
 */
export async function runKnowledgeTurn(options: KnowledgeTurnOptions): Promise<KnowledgeTurnResult> {
  const { config } = options;
  const guard = createTurnGuard();
  const now = options.now ?? Date.now;
  const startedAt = now();
  const secondaryIndexVersion = config.secondary?.expectations.indexVersion ?? null;

  const result = (
    outcome: KnowledgeOutcome,
    extra: Partial<KnowledgeTurnResult> = {},
  ): KnowledgeTurnResult => ({
    outcome,
    injectable: false,
    health: "skipped",
    healthCached: false,
    healthNetworkCalls: 0,
    healthMs: 0,
    retrievalMs: 0,
    elapsedMs: 0,
    guard,
    library: "help",
    indexVersion: null,
    secondaryIndexVersion,
    ...extra,
  });

  if (!config.enabled || config.mode === "off" || !config.baseUrl) {
    return result({ kind: "skipped", reason: "disabled" });
  }

  // R6：空白、超长、已取消的请求在**健康请求之前**直接跳过，省掉一次网络
  const query = (options.query ?? "").trim();
  if (!query) {
    return result({ kind: "skipped", reason: "empty_query" });
  }
  if (query.length > MAX_QUERY_CHARS) {
    return result({ kind: "skipped", reason: "query_too_long" });
  }
  if (options.signal?.aborted) {
    return result({ kind: "failed", mode: config.mode, reason: "aborted", elapsedMs: 0 });
  }

  // 0) 轻量意图路由：只决定「打哪个库」，不要求网络与模型
  const route = resolveKnowledgeRoute(query, config);
  if (!route) {
    return result({ kind: "skipped", reason: "disabled" });
  }

  const budgetMs = Math.max(1, options.budgetMs ?? config.timeoutMs);
  const deadline = startedAt + budgetMs;
  const remaining = () => deadline - now();
  const deadlineSignal = AbortSignal.timeout(budgetMs);
  const signal = options.signal ? AbortSignal.any([options.signal, deadlineSignal]) : deadlineSignal;

  // 1) 健康核验（缓存命中则零网络）
  const checker = healthCheckerFor(
    route,
    { ttlMs: config.healthTtlMs, timeoutMs: config.timeoutMs },
    options.fetchImpl,
  );
  const healthStartedAt = now();
  const health = await checker.check(signal);
  const healthMs = now() - healthStartedAt;
  /* 共享健康检查只由真正发起网络的那一个调用方计 1 次；加入 inflight 的调用方计 0。 */
  const healthNetworkCalls = health.networkCalls ?? 0;
  const healthCached = health.cached === true;
  if (!health.ok) {
    return result(
      {
        kind: "failed",
        mode: config.mode,
        reason: "unavailable",
        detail: health.reason,
        elapsedMs: now() - startedAt,
      },
      {
        health: health.reason,
        healthCached,
        healthNetworkCalls,
        healthMs,
        elapsedMs: now() - startedAt,
        library: route.library,
      },
    );
  }

  // 2) 预算已耗尽：不再检索（共享预算，不叠加）
  if (remaining() <= 0) {
    return result(
      { kind: "failed", mode: config.mode, reason: "timeout", elapsedMs: now() - startedAt },
      {
        health: "ok",
        healthCached,
        healthNetworkCalls,
        healthMs,
        elapsedMs: now() - startedAt,
        library: route.library,
      },
    );
  }

  // 3) 检索：地址与版本都来自命中的库；help 请求体保持旧形状（不带 domain）
  /* 检索扩展只作用于发给知识服务的 query；调用方拿到的 query、提示词与落库仍是原问题。 */
  const expanded = deterministicRetrievalQuery(query) ?? expandQueryForRetrieval(query);
  const outcome = await retrieveKnowledge({
    config: { ...config, baseUrl: route.baseUrl },
    /* 命中确定性规则时用证据原文检索（更稳拿到目标切片）；否则按意图扩展关键词。 */
    query: expanded.length <= MAX_QUERY_CHARS ? expanded : query,
    expectedIndexVersion: health.snapshot.indexVersion ?? "",
    domain: route.library === "models" ? "models" : undefined,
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

  const indexVersion =
    health.snapshot.indexVersion ?? (outcome.kind === "ok" ? outcome.response.index_version : null);
  const injectable = config.mode === "answer" && outcome.kind === "ok" && outcome.response.hits.length > 0;
  return {
    outcome,
    injectable,
    health: "ok",
    healthCached,
    healthNetworkCalls,
    healthMs,
    retrievalMs: "elapsedMs" in outcome ? outcome.elapsedMs : 0,
    elapsedMs: now() - startedAt,
    guard,
    library: route.library,
    indexVersion,
    secondaryIndexVersion,
  };
}
