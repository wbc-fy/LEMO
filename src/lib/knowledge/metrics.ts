import "server-only";

/**
 * P2-F1：知识检索运行指标（**不含用户内容/凭据**）。
 *
 * 每次请求一行写入 `agent_usage_requests.knowledgeMetrics`（已有额度请求行，复用现有体系）。
 * 字段只包含模式、结果、耗时、证据计数与并发槽快照，便于离线脚本聚合 p50/p95/p99 与错误率。
 * 不保存原始问题、token、完整对话、页面内容或知识摘录正文。
 */
export type KnowledgeMetrics = {
  /** off / shadow / answer */
  mode: "off" | "shadow" | "answer";
  skipped: boolean;
  /** disabled / pure_calculation / empty_query / query_too_long / already_retrieved … */
  skipReason: string | null;
  /** 是否真正发起过检索 */
  retrieved: boolean;
  health: {
    outcome: string;
    cached: boolean;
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
    items: number;
    chars: number;
    /** 证据包装后的估算 token 数 */
    tokens: number;
  };
  timings: {
    firstTokenMs: number;
    totalMs: number;
  };
  concurrency: {
    activeAtStart: number;
    activeAtEnd: number;
    maxActive: number;
    limit: number;
  };
};

export function emptyKnowledgeMetrics(input: {
  mode: KnowledgeMetrics["mode"];
  limit: number;
  activeAtStart: number;
  skipReason: string;
}): KnowledgeMetrics {
  return {
    mode: input.mode,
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
    evidence: { items: 0, chars: 0, tokens: 0 },
    timings: { firstTokenMs: 0, totalMs: 0 },
    concurrency: {
      activeAtStart: input.activeAtStart,
      activeAtEnd: input.activeAtStart,
      maxActive: input.activeAtStart,
      limit: input.limit,
    },
  };
}
