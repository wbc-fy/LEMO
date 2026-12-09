import "server-only";

/**
 * P2-F1 / R1：知识检索运行指标（**不含用户内容/凭据**）。
 *
 * 每次请求一行写入 `agent_usage_requests.knowledgeMetrics`（已有额度请求行，复用现有体系）。
 * - `retrievalState` 明确区分 skipped / not_started / started；
 * - 健康检查、实际检索、完整知识回合附加耗时分开记录；
 * - 候选证据与最终注入证据分开计数；
 * - 不保存原始问题、token、完整对话、页面内容或知识摘录正文。
 */
export type KnowledgeMetrics = {
  /** off / shadow / answer */
  mode: "off" | "shadow" | "answer";
  /** skipped=主动跳过；not_started=健康/预算失败未发起检索；started=实际发起 */
  retrievalState: "skipped" | "not_started" | "started";
  skipped: boolean;
  /** disabled / pure_calculation / empty_query / query_too_long / already_retrieved … */
  skipReason: string | null;
  /** 是否真正发起过检索 */
  retrieved: boolean;
  health: {
    outcome: string;
    cached: boolean;
    /** 本请求真正发起的健康网络调用（加入共享 inflight 计 0） */
    networkCalls: number;
    elapsedMs: number;
  };
  retrieval: {
    outcome: string;
    reason: string | null;
    status: number | null;
    evidenceStatus: string | null;
    hits: number;
    elapsedMs: number;
  };
  evidence: {
    /** 通过授权/切片预算的候选证据 */
    candidates: { items: number; chars: number; tokens: number };
    /** 最终真正注入模型的证据（预算裁剪后） */
    injected: { items: number; chars: number; tokens: number };
  };
  timings: {
    firstTokenMs: number;
    /** 完整知识回合（健康 + 检索）附加耗时 */
    knowledgeTurnMs: number;
    /** 单轮流总耗时 */
    totalMs: number;
  };
  concurrency: {
    activeAtStart: number;
    activeAtEnd: number;
    /** 进程启动以来的峰值；时间范围由 scope/processStartedAt 明确 */
    maxActive: number;
    maxActiveSince: string;
    processStartedAt: string;
    limit: number;
    scope: "process_since_start";
  };
};

export function emptyKnowledgeMetrics(input: {
  mode: KnowledgeMetrics["mode"];
  limit: number;
  activeAtStart: number;
  skipReason: string;
  retrievalState?: KnowledgeMetrics["retrievalState"];
  maxActive?: number;
  maxActiveSince?: string;
  processStartedAt: string;
}): KnowledgeMetrics {
  return {
    mode: input.mode,
    retrievalState: input.retrievalState ?? "skipped",
    skipped: true,
    skipReason: input.skipReason,
    retrieved: false,
    health: { outcome: "skipped", cached: false, networkCalls: 0, elapsedMs: 0 },
    retrieval: {
      outcome: "skipped",
      reason: null,
      status: null,
      evidenceStatus: null,
      hits: 0,
      elapsedMs: 0,
    },
    evidence: {
      candidates: { items: 0, chars: 0, tokens: 0 },
      injected: { items: 0, chars: 0, tokens: 0 },
    },
    timings: { firstTokenMs: 0, knowledgeTurnMs: 0, totalMs: 0 },
    concurrency: {
      activeAtStart: input.activeAtStart,
      activeAtEnd: input.activeAtStart,
      maxActive: input.maxActive ?? input.activeAtStart,
      maxActiveSince: input.maxActiveSince ?? input.processStartedAt,
      processStartedAt: input.processStartedAt,
      limit: input.limit,
      scope: "process_since_start",
    },
  };
}

/**
 * 严格白名单清洗：只保留已知字段/类型/枚举/范围；未知字段、嵌套冒名、
 * 越界数字、超长或非 ISO 字符串一律拒绝。
 * 返回 null 表示指标不可用（不阻断结算，只是不写指标）。
 */
const MODES = ["off", "shadow", "answer"] as const;
const STATES = ["skipped", "not_started", "started"] as const;
const SKIP_REASONS = [
  "disabled",
  "skipped",
  "pure_calculation",
  "empty_query",
  "query_too_long",
  "already_retrieved",
] as const;
const HEALTH_OUTCOMES = [
  "ok",
  "skipped",
  "invalidated",
  "unavailable",
  "schema_error",
  "mode_mismatch",
  "engine_mismatch",
  "auth_unhealthy",
  "config_not_frozen",
  "config_mismatch",
  "index_mismatch",
  "timeout",
  "aborted",
  "body_too_large",
] as const;
const RETRIEVAL_OUTCOMES = ["ok", "skipped", "failed"] as const;
const RETRIEVAL_REASONS = [
  "timeout",
  "aborted",
  "unavailable",
  "http_error",
  "schema_error",
  "semantic_error",
  "body_too_large",
  "index_unverified",
  "index_mismatch",
  "disabled",
  "empty_query",
  "query_too_long",
  "already_retrieved",
] as const;
const EVIDENCE_STATUS = ["sufficient", "insufficient", "conflict", "none"] as const;

export function sanitizeKnowledgeMetrics(value: unknown): KnowledgeMetrics | null {
  const obj = (v: unknown): Record<string, unknown> | null =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  const onlyKeys = (row: Record<string, unknown>, allowed: readonly string[]): boolean =>
    Object.keys(row).every((key) => allowed.includes(key));
  const isInt = (v: unknown, min: number, max: number): v is number =>
    typeof v === "number" && Number.isFinite(v) && Math.floor(v) === v && v >= min && v <= max;
  const isNum = (v: unknown, min: number, max: number): v is number =>
    typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
  const isEnum = <T extends string>(v: unknown, allowed: readonly T[]): v is T =>
    typeof v === "string" && (allowed as readonly string[]).includes(v);
  const isIso = (v: unknown): v is string =>
    typeof v === "string" && v.length <= 40 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v);

  const raw = obj(value);
  if (!raw) return null;
  if (!onlyKeys(raw, ["mode", "retrievalState", "skipped", "skipReason", "retrieved", "health", "retrieval", "evidence", "timings", "concurrency"])) {
    return null;
  }
  if (!isEnum(raw.mode, MODES) || !isEnum(raw.retrievalState, STATES)) return null;
  if (typeof raw.skipped !== "boolean" || typeof raw.retrieved !== "boolean") return null;
  if (raw.skipReason !== null && !isEnum(raw.skipReason, SKIP_REASONS)) return null;

  const health = obj(raw.health);
  if (
    !health ||
    !onlyKeys(health, ["outcome", "cached", "networkCalls", "elapsedMs"]) ||
    !isEnum(health.outcome, HEALTH_OUTCOMES) ||
    typeof health.cached !== "boolean" ||
    !isInt(health.networkCalls, 0, 100) ||
    !isNum(health.elapsedMs, 0, 600000)
  ) {
    return null;
  }
  const retrieval = obj(raw.retrieval);
  if (
    !retrieval ||
    !onlyKeys(retrieval, ["outcome", "reason", "status", "evidenceStatus", "hits", "elapsedMs"]) ||
    !isEnum(retrieval.outcome, RETRIEVAL_OUTCOMES) ||
    (retrieval.reason !== null && !isEnum(retrieval.reason, RETRIEVAL_REASONS)) ||
    (retrieval.status !== null && !isInt(retrieval.status, 100, 599)) ||
    (retrieval.evidenceStatus !== null && !isEnum(retrieval.evidenceStatus, EVIDENCE_STATUS)) ||
    !isInt(retrieval.hits, 0, 10) ||
    !isNum(retrieval.elapsedMs, 0, 600000)
  ) {
    return null;
  }
  const evidence = obj(raw.evidence);
  if (!evidence || !onlyKeys(evidence, ["candidates", "injected"])) return null;
  const counter = (v: unknown): { items: number; chars: number; tokens: number } | null => {
    const row = obj(v);
    if (!row || !onlyKeys(row, ["items", "chars", "tokens"])) return null;
    if (!isInt(row.items, 0, 10) || !isInt(row.chars, 0, 100000) || !isInt(row.tokens, 0, 100000)) return null;
    return { items: row.items, chars: row.chars, tokens: row.tokens };
  };
  const candidates = counter(evidence.candidates);
  const injected = counter(evidence.injected);
  if (!candidates || !injected) return null;
  const timings = obj(raw.timings);
  if (
    !timings ||
    !onlyKeys(timings, ["firstTokenMs", "knowledgeTurnMs", "totalMs"]) ||
    !isNum(timings.firstTokenMs, 0, 600000) ||
    !isNum(timings.knowledgeTurnMs, 0, 600000) ||
    !isNum(timings.totalMs, 0, 600000)
  ) {
    return null;
  }
  const concurrency = obj(raw.concurrency);
  if (
    !concurrency ||
    !onlyKeys(concurrency, [
      "activeAtStart",
      "activeAtEnd",
      "maxActive",
      "maxActiveSince",
      "processStartedAt",
      "limit",
      "scope",
    ]) ||
    !isInt(concurrency.activeAtStart, 0, 1000) ||
    !isInt(concurrency.activeAtEnd, 0, 1000) ||
    !isInt(concurrency.maxActive, 0, 1000) ||
    !isIso(concurrency.maxActiveSince) ||
    !isIso(concurrency.processStartedAt) ||
    !isInt(concurrency.limit, 1, 100) ||
    concurrency.scope !== "process_since_start"
  ) {
    return null;
  }
  if (raw.retrievalState === "started") {
    if (raw.retrieved !== true || retrieval.outcome === "skipped") return null;
  } else if (raw.retrievalState === "not_started") {
    if (raw.retrieved !== false || retrieval.outcome !== "failed") return null;
  } else if (raw.skipped !== true || retrieval.outcome !== "skipped") {
    return null;
  }
  return {
    mode: raw.mode,
    retrievalState: raw.retrievalState,
    skipped: raw.skipped,
    skipReason: raw.skipReason,
    retrieved: raw.retrieved,
    health: {
      outcome: health.outcome,
      cached: health.cached,
      networkCalls: health.networkCalls,
      elapsedMs: health.elapsedMs,
    },
    retrieval: {
      outcome: retrieval.outcome,
      reason: retrieval.reason,
      status: retrieval.status,
      evidenceStatus: retrieval.evidenceStatus,
      hits: retrieval.hits,
      elapsedMs: retrieval.elapsedMs,
    },
    evidence: { candidates, injected },
    timings: {
      firstTokenMs: timings.firstTokenMs,
      knowledgeTurnMs: timings.knowledgeTurnMs,
      totalMs: timings.totalMs,
    },
    concurrency: {
      activeAtStart: concurrency.activeAtStart,
      activeAtEnd: concurrency.activeAtEnd,
      maxActive: concurrency.maxActive,
      maxActiveSince: concurrency.maxActiveSince,
      processStartedAt: concurrency.processStartedAt,
      limit: concurrency.limit,
      scope: "process_since_start",
    },
  };
}
