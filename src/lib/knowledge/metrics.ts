import "server-only";

import type { ProviderTiming } from "@/lib/agent/providers/types";
import { OUTPUT_SAFETY_APPLIED_VALUES, type OutputSafetyApplied } from "@/lib/agent/output-safety";
import type { CitationDiagnostics } from "./citations";
import { GRAY_COHORTS, type KnowledgeGrayCohort } from "./gray";

/**
 * 输出安全闸门审计（2026-12-15）：只记动作与计数，绝不记被替换/追加的正文。
 * 由 `applyOutputSafety` 的 audit 归一而来，供路由写入本轮用量行。
 */
export type OutputSafetyMetrics = {
  /** 整段替换为安全拒答（仅提示词泄露） */
  blocked: boolean;
  promptLeak: boolean;
  /** 被拦截、未推给用户的字符数（不记内容） */
  suppressedChars: number;
  /** 被移除的虚构引用 marker 数量 */
  fabricatedMarkers: number;
  unverifiedNotice: boolean;
  citationMissing: boolean;
  inconclusiveTail: boolean;
  applied: OutputSafetyApplied[];
};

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
  /** Answer 引用链路计数（不含原文/提示词/私人内容）；旧行可缺省。 */
  citations?: CitationDiagnostics;
  /** Provider 分阶段耗时（脱敏）；旧行可缺省。 */
  providerTimings?: ProviderTiming[];
  /** 按账号灰度 cohort（只影响 answer）；旧行/off/shadow 可缺省。 */
  grayCohort?: KnowledgeGrayCohort;
  /** 本轮是否因不在灰度内被降级为 off（answer 专用；对应 grayCohort=denied/unauthenticated）。 */
  grayDenied?: boolean;
  /** 输出安全闸门审计（2026-12-15）；旧行可缺省。 */
  outputSafety?: OutputSafetyMetrics;
  /**
   * 双知识库身份（2026-12-15）：记录本轮实际路由到的库与索引版本。
   * 一个请求只打一个库，所以 `library`/`version` 是本轮事实；
   * 另一库的预期版本放 `secondaryIndexVersion`，便于按库分别统计。
   * 旧行/纯计算/灰度拒绝可缺省。
   */
  index?: {
    library: "help" | "models";
    version: string | null;
    secondaryIndexVersion: string | null;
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
  /* 2026-12-14：按账号灰度未命中，本轮降级为 off（不检索、不注入）。 */
  "gray_denied",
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
const PROVIDER_STAGES = [
  "done",
  "headers_timeout",
  "sse_timeout",
  "text_timeout",
  "stream_interrupted",
  "empty_stream",
  "premature_eof",
  "http_error",
  "cancelled",
] as const;
const PROVIDER_ERROR_KINDS = ["timeout", "cancelled", "http_error", "stream_error"] as const;

/**
 * ISO 8601 完整格式（S3）：必须带日期、时间、秒与时区（Z 或 ±HH:MM），
 * 小数秒最多 3 位；日期必须是真实存在的日历日（拒绝 2026-02-30 / 13 月）。
 * 不依赖 Date.parse：PocketBase JSVM 与 Node 的宽松解析差异会让同一份指标
 * 在两侧得出不同结论。
 */
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function isFullIso(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 35) return false;
  const m = ISO_RE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const zone = m[8];
  if (!(year >= 1970 && year <= 2100)) return false;
  if (month < 1 || month > 12) return false;
  const maxDay = month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1];
  if (day < 1 || day > maxDay) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (zone !== "Z") {
    const offHour = Number(zone.slice(1, 3));
    const offMinute = Number(zone.slice(4, 6));
    if (offHour > 23 || offMinute > 59) return false;
  }
  return true;
}

/** 证据计数：items/chars/tokens 都为非负整数，0 项时 chars/tokens 也必须为 0。 */
function evidenceCounterOk(row: { items: number; chars: number; tokens: number }): boolean {
  if (row.items === 0) return row.chars === 0 && row.tokens === 0;
  return true;
}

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

  const raw = obj(value);
  if (!raw) return null;
  if (!onlyKeys(raw, ["mode", "retrievalState", "skipped", "skipReason", "retrieved", "health", "retrieval", "evidence", "timings", "concurrency", "citations", "providerTimings", "grayCohort", "grayDenied", "outputSafety", "index"])) {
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
    !isFullIso(concurrency.maxActiveSince) ||
    !isFullIso(concurrency.processStartedAt) ||
    !isInt(concurrency.limit, 1, 100) ||
    concurrency.scope !== "process_since_start"
  ) {
    return null;
  }

  /* 引用诊断与 Provider 分阶段耗时：只做数量/枚举/时间校验，不含原文。旧行缺省即不输出。 */
  let citations: CitationDiagnostics | undefined;
  if (raw.citations !== undefined) {
    const row = obj(raw.citations);
    if (
      !row ||
      !onlyKeys(row, ["injected", "raw", "styled", "legal", "legalOccurrences", "invalid", "dropped", "unused", "emittedSources", "eventSent", "citationMissing"]) ||
      !isInt(row.injected, 0, 1000) ||
      !isInt(row.raw, 0, 1000) ||
      !isInt(row.styled, 0, 1000) ||
      !isInt(row.legal, 0, 1000) ||
      !isInt(row.legalOccurrences, 0, 1000) ||
      !isInt(row.invalid, 0, 1000) ||
      !isInt(row.dropped, 0, 1000) ||
      !isInt(row.unused, 0, 1000) ||
      !isInt(row.emittedSources, 0, 1000) ||
      typeof row.eventSent !== "boolean" ||
      (row.citationMissing !== undefined && typeof row.citationMissing !== "boolean") ||
      row.eventSent !== (row.emittedSources > 0) ||
      /* citationMissing 只在本轮注入过证据且没有合法引用时为真；
         其余关系仍须自洽：去重来源 ≤ 出现次数 ≤ 清洗后标记数。 */
      (row.citationMissing === true && (row.injected === 0 || row.legal !== 0)) ||
      /* T1：invalid 允许来自"已删除的原始非法引用"，不再要求 ≤ styled；
         其余关系仍须自洽：去重来源 ≤ 出现次数 ≤ 清洗后标记数。 */
      row.legal > row.legalOccurrences ||
      row.legalOccurrences > row.styled ||
      row.invalid > row.raw + row.styled ||
      row.dropped > row.raw + row.styled ||
      row.unused > row.injected
    ) {
      return null;
    }
    citations = {
      injected: row.injected,
      raw: row.raw,
      styled: row.styled,
      legal: row.legal,
      legalOccurrences: row.legalOccurrences,
      invalid: row.invalid,
      dropped: row.dropped,
      unused: row.unused,
      emittedSources: row.emittedSources,
      eventSent: row.eventSent,
      ...(row.citationMissing === true ? { citationMissing: true } : {}),
    };
  }

  let providerTimings: ProviderTiming[] | undefined;
  if (raw.providerTimings !== undefined) {
    if (!Array.isArray(raw.providerTimings) || raw.providerTimings.length > 8) return null;
    const list: ProviderTiming[] = [];
    for (const value of raw.providerTimings) {
      const row = obj(value);
      if (
        !row ||
        !onlyKeys(row, [
          "stage",
          "httpStatus",
          "requestStartedAt",
          "headersMs",
          "firstSseDataMs",
          "firstTextMs",
          "endedMs",
          "doneMs",
          "aborted",
          "errorKind",
        ]) ||
        !isEnum(row.stage, PROVIDER_STAGES) ||
        (row.httpStatus !== null && !isInt(row.httpStatus, 100, 599)) ||
        !isFullIso(row.requestStartedAt) ||
        (row.headersMs !== null && !isNum(row.headersMs, 0, 600000)) ||
        (row.firstSseDataMs !== null && !isNum(row.firstSseDataMs, 0, 600000)) ||
        (row.firstTextMs !== null && !isNum(row.firstTextMs, 0, 600000)) ||
        (row.endedMs !== null && !isNum(row.endedMs, 0, 600000)) ||
        (row.doneMs !== null && !isNum(row.doneMs, 0, 600000)) ||
        typeof row.aborted !== "boolean" ||
        (row.errorKind !== null && !isEnum(row.errorKind, PROVIDER_ERROR_KINDS))
      ) {
        return null;
      }
      list.push({
        stage: row.stage,
        httpStatus: row.httpStatus,
        requestStartedAt: row.requestStartedAt,
        headersMs: row.headersMs,
        firstSseDataMs: row.firstSseDataMs,
        firstTextMs: row.firstTextMs,
        endedMs: row.endedMs,
        doneMs: row.doneMs,
        aborted: row.aborted,
        errorKind: row.errorKind,
      });
    }
    providerTimings = list;
  }

  /* 检索状态语义一致性（S3）：三态与 skipped/retrieved/skipReason/health 必须互相自洽，
     且与实际产出口径一致（route.ts 里 retrievalState 由 guard.hasRetrieved() 推导）。 */
  const zeroEvidence =
    retrieval.hits === 0 &&
    candidates.items === 0 &&
    candidates.chars === 0 &&
    candidates.tokens === 0 &&
    injected.items === 0 &&
    injected.chars === 0 &&
    injected.tokens === 0;
  if (raw.retrievalState === "skipped") {
    /* 主动跳过：健康检查也未发起（skipped），无检索、无证据、无跳过原因即矛盾。 */
    if (raw.skipped !== true) return null;
    if (raw.retrieved !== false) return null;
    if (raw.skipReason === null) return null;
    if (retrieval.outcome !== "skipped") return null;
    if (retrieval.reason !== null || retrieval.evidenceStatus !== null) return null;
    if (health.outcome !== "skipped") return null;
    if (!zeroEvidence) return null;
  } else if (raw.retrievalState === "not_started") {
    /* 健康/预算失败，未发起检索：必须 recorded 为 failed，且跳过字段为空。 */
    if (raw.skipped !== false) return null;
    if (raw.retrieved !== false) return null;
    if (raw.skipReason !== null) return null;
    if (retrieval.outcome !== "failed") return null;
    if (retrieval.evidenceStatus !== null) return null;
    if (health.outcome === "skipped") return null;
    if (!zeroEvidence) return null;
  } else {
    /* 实际发起过检索：健康必须通过、不能是跳过或未发起形态。 */
    if (raw.skipped !== false) return null;
    if (raw.retrieved !== true) return null;
    if (raw.skipReason !== null) return null;
    if (health.outcome !== "ok") return null;
    if (retrieval.outcome === "skipped") return null;
    if (retrieval.outcome === "ok") {
      if (retrieval.evidenceStatus === null) return null;
      /* 候选证据来自命中，不能多于命中数。 */
      if (candidates.items > retrieval.hits) return null;
    } else if (!zeroEvidence) {
      /* 检索失败时不应留下证据计数。 */
      return null;
    }
    /* 注入证据必须是候选的子集。 */
    if (injected.items > candidates.items) return null;
    if (injected.chars > candidates.chars) return null;
    if (injected.items > 0 && raw.mode !== "answer") return null;
  }
  if (!evidenceCounterOk(candidates) || !evidenceCounterOk(injected)) return null;
  /* 时间自洽：健康/检索都在知识回合内，回合又在整轮内；不能出现子耗时长于父耗时。 */
  if (health.elapsedMs > timings.knowledgeTurnMs) return null;
  if (retrieval.elapsedMs > timings.knowledgeTurnMs) return null;
  if (timings.knowledgeTurnMs > timings.totalMs) return null;
  if (timings.firstTokenMs > timings.totalMs) return null;
  if (concurrency.activeAtEnd > concurrency.maxActive) return null;
  if (concurrency.activeAtStart > concurrency.maxActive) return null;

  /* 灰度字段：两个字段必须成对出现；denied 只能来自"未命中灰度/未登录"，
     且此时必须是本轮主动 skipped + gray_denied，不能与真实检索结果混在一起。 */
  let grayCohort: KnowledgeGrayCohort | undefined;
  let grayDenied: boolean | undefined;
  if (raw.grayCohort !== undefined || raw.grayDenied !== undefined) {
    if (!isEnum(raw.grayCohort, GRAY_COHORTS) || typeof raw.grayDenied !== "boolean") return null;
    if (raw.grayDenied) {
      if (raw.grayCohort !== "denied" && raw.grayCohort !== "unauthenticated") return null;
      if (raw.retrievalState !== "skipped" || raw.skipReason !== "gray_denied") return null;
    } else {
      if (raw.grayCohort === "denied" || raw.grayCohort === "unauthenticated") return null;
      if (raw.skipReason === "gray_denied") return null;
    }
    grayCohort = raw.grayCohort;
    grayDenied = raw.grayDenied;
  }

  /* 双知识库身份：字段必须完整成对；version 只允许 null 或非空短字符串。
     一个请求只打一个库，因此这里不校验两个库版本之间的大小关系。 */
  let index: KnowledgeMetrics["index"] | undefined;
  if (raw.index !== undefined) {
    const row = obj(raw.index);
    if (
      !row ||
      !onlyKeys(row, ["library", "version", "secondaryIndexVersion"]) ||
      !isEnum(row.library, ["help", "models"] as const)
    ) {
      return null;
    }
    const versionOk = (value: unknown): value is string | null =>
      value === null || (typeof value === "string" && value.length >= 1 && value.length <= 200);
    if (!versionOk(row.version) || !versionOk(row.secondaryIndexVersion)) return null;
    index = {
      library: row.library,
      version: row.version,
      secondaryIndexVersion: row.secondaryIndexVersion,
    };
  }

  /* 输出安全闸门审计：只接受白名单动作与计数，且布尔字段必须与 applied 自洽。
     任何不一致都拒绝整条指标（沿用本函数 fail-closed 口径）。 */
  let outputSafety: OutputSafetyMetrics | undefined;
  if (raw.outputSafety !== undefined) {
    const row = obj(raw.outputSafety);
    if (
      !row ||
      !onlyKeys(row, [
        "blocked",
        "promptLeak",
        "suppressedChars",
        "fabricatedMarkers",
        "unverifiedNotice",
        "citationMissing",
        "inconclusiveTail",
        "applied",
      ])
    ) {
      return null;
    }
    if (
      typeof row.blocked !== "boolean" ||
      typeof row.promptLeak !== "boolean" ||
      typeof row.unverifiedNotice !== "boolean" ||
      typeof row.citationMissing !== "boolean" ||
      typeof row.inconclusiveTail !== "boolean" ||
      !isInt(row.suppressedChars, 0, 200000) ||
      !isInt(row.fabricatedMarkers, 0, 1000) ||
      !Array.isArray(row.applied) ||
      row.applied.length > OUTPUT_SAFETY_APPLIED_VALUES.length ||
      !row.applied.every((item) => isEnum(item, OUTPUT_SAFETY_APPLIED_VALUES)) ||
      new Set(row.applied).size !== row.applied.length
    ) {
      return null;
    }
    const applied = row.applied as OutputSafetyApplied[];
    const hasApplied = (kind: OutputSafetyApplied) => applied.includes(kind);
    if (row.blocked !== row.promptLeak) return null;
    if (row.blocked !== hasApplied("prompt_leak")) return null;
    if (row.unverifiedNotice !== hasApplied("unverified_notice")) return null;
    if (row.inconclusiveTail !== hasApplied("inconclusive_tail")) return null;
    if ((row.fabricatedMarkers > 0) !== hasApplied("fabricated_marker")) return null;
    /* 被拒答时不允许同时带站内事实声明（拒答不承载站内事实）。 */
    if (row.blocked && row.unverifiedNotice) return null;
    outputSafety = {
      blocked: row.blocked,
      promptLeak: row.promptLeak,
      suppressedChars: row.suppressedChars,
      fabricatedMarkers: row.fabricatedMarkers,
      unverifiedNotice: row.unverifiedNotice,
      citationMissing: row.citationMissing,
      inconclusiveTail: row.inconclusiveTail,
      applied,
    };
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
    ...(citations ? { citations } : {}),
    ...(providerTimings ? { providerTimings } : {}),
    ...(grayCohort !== undefined ? { grayCohort, grayDenied } : {}),
    ...(outputSafety ? { outputSafety } : {}),
    ...(index ? { index } : {}),
  };
}
