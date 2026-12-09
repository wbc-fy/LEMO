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
 * 严格白名单清洗：只保留已知字段/类型；未知字段一律丢弃。
 * 返回 null 表示顶层结构不可用（不阻断结算，只是不写指标）。
 */
export function sanitizeKnowledgeMetrics(value: unknown): KnowledgeMetrics | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const mode = raw.mode;
  if (mode !== "off" && mode !== "shadow" && mode !== "answer") return null;
  const retrievalState = raw.retrievalState;
  if (retrievalState !== "skipped" && retrievalState !== "not_started" && retrievalState !== "started") {
    return null;
  }
  const num = (v: unknown, fallback = 0): number =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
  const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  const health = obj(raw.health);
  const retrieval = obj(raw.retrieval);
  const evidence = obj(raw.evidence);
  const candidates = obj(evidence.candidates);
  const injected = obj(evidence.injected);
  const timings = obj(raw.timings);
  const concurrency = obj(raw.concurrency);
  const status = retrieval.status;
  return {
    mode,
    retrievalState,
    skipped: raw.skipped === true,
    skipReason: raw.skipReason == null ? null : str(raw.skipReason, 80),
    retrieved: raw.retrieved === true,
    health: {
      outcome: str(health.outcome, 40) || "unknown",
      cached: health.cached === true,
      networkCalls: Math.floor(num(health.networkCalls)),
      elapsedMs: num(health.elapsedMs),
    },
    retrieval: {
      outcome: str(retrieval.outcome, 40) || "unknown",
      reason: retrieval.reason == null ? null : str(retrieval.reason, 80),
      status: typeof status === "number" && Number.isFinite(status) ? status : null,
      evidenceStatus: retrieval.evidenceStatus == null ? null : str(retrieval.evidenceStatus, 40),
      hits: Math.floor(num(retrieval.hits)),
      elapsedMs: num(retrieval.elapsedMs),
    },
    evidence: {
      candidates: {
        items: Math.floor(num(candidates.items)),
        chars: Math.floor(num(candidates.chars)),
        tokens: Math.floor(num(candidates.tokens)),
      },
      injected: {
        items: Math.floor(num(injected.items)),
        chars: Math.floor(num(injected.chars)),
        tokens: Math.floor(num(injected.tokens)),
      },
    },
    timings: {
      firstTokenMs: num(timings.firstTokenMs),
      knowledgeTurnMs: num(timings.knowledgeTurnMs),
      totalMs: num(timings.totalMs),
    },
    concurrency: {
      activeAtStart: Math.floor(num(concurrency.activeAtStart)),
      activeAtEnd: Math.floor(num(concurrency.activeAtEnd)),
      maxActive: Math.floor(num(concurrency.maxActive)),
      maxActiveSince: str(concurrency.maxActiveSince, 40),
      processStartedAt: str(concurrency.processStartedAt, 40),
      limit: Math.floor(num(concurrency.limit)),
      scope: "process_since_start",
    },
  };
}
