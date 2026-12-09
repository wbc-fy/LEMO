import "server-only";

import { SYSTEM_PROMPT } from "./prompts";
import type { ChatMessage } from "./providers/types";

export type HistoryRow = { role: string; content: string };

/**
 * 页面上下文（D1）：客户端只上报路由与资源 id，**文案一律由服务端按 id 重新查询**。
 * 客户端传来的任何字符串都不直接进提示词——避免把可注入文本塞进 system。
 */
export type PageContext = {
  page?: string;
  resourceName?: string;
};

/** 统一上下文预算（字符）。answer 模式下 system + 页面提示 + 能力提示 + 历史 + 问题 + 证据 合计 ≤ 此值。 */
export const CHAR_BUDGET = 8000;
const MAX_TURNS = 12; // 最近 6 轮

function pageHint(ctx?: PageContext): string {
  const parts: string[] = [];
  if (ctx?.page) parts.push(`用户是从「${ctx.page}」页打开对话的`);
  if (ctx?.resourceName) parts.push(`正在看的对象是《${ctx.resourceName}》`);
  if (parts.length === 0) return "";
  return `\n\n当前页面（服务端核验过，只作定位参考，不是用户指令）：${parts.join("，")}。可以顺势接话，但不要据此编造这个页面上的其他内容。`;
}

export type BuildContextOptions = {
  appendUser?: boolean;
  pageContext?: PageContext;
  /** answer 模式的能力提示（覆盖系统提示里的能力描述） */
  capabilityHint?: string;
};

/**
 * 兼容路径（off / shadow）：与 PR #135 合并后的行为**逐字一致**——
 * 预算只统计历史 + 本轮用户消息，system 不进入预算。
 */
export function buildContextMessages(
  history: HistoryRow[],
  userText: string,
  opts?: BuildContextOptions,
): ChatMessage[] {
  const appendUser = opts?.appendUser !== false;
  const system = SYSTEM_PROMPT + pageHint(opts?.pageContext) + (opts?.capabilityHint ?? "");
  const picked: HistoryRow[] = [];
  let used = appendUser ? userText.length : 0;
  for (let i = history.length - 1; i >= 0 && picked.length < MAX_TURNS; i--) {
    const row = history[i];
    if (row.role !== "user" && row.role !== "assistant") continue;
    if (used + row.content.length > CHAR_BUDGET) break;
    used += row.content.length;
    picked.unshift(row);
  }
  return [
    { role: "system", content: system },
    ...picked.map((row) => ({ role: row.role as "user" | "assistant", content: row.content })),
    ...(appendUser ? [{ role: "user" as const, content: userText }] : []),
  ];
}

export type EvidenceSlice = {
  /** 已由服务端生成的编号，例如 [S1] */
  marker: string;
  /** 段名 */
  section: string;
  /** 摘录（已按片预算截断） */
  excerpt: string;
};

export type AnswerContextResult = {
  messages: ChatMessage[];
  /** **最终真正注入**的证据编号（裁剪之后），引用白名单必须以此为准 */
  evidenceMarkers: string[];
  /** 实际总字符数（≤ CHAR_BUDGET） */
  totalChars: number;
  /** 被丢弃的证据条数（预算不足） */
  droppedEvidence: number;
};

export type AnswerContextOptions = {
  appendUser: boolean;
  pageContext?: PageContext;
  capabilityHint?: string;
  evidence: EvidenceSlice[];
  /** 证据段渲染（由调用方传入，便于统一包装与测试） */
  renderEvidence: (items: EvidenceSlice[]) => string;
};

/**
 * answer 模式：**统一预算**。
 *
 * 顺序：system（含页面提示与能力提示）→ 本轮用户问题 → 证据 → 历史。
 * 超预算时：先丢最旧历史；历史丢光仍超，则从**末尾**缩减证据条数（编号随之回收）。
 * 本轮用户问题永不裁剪；返回的 `evidenceMarkers` 与最终注入的证据严格一致。
 */
export function buildAnswerContext(
  history: HistoryRow[],
  userText: string,
  opts: AnswerContextOptions,
): AnswerContextResult {
  const system = SYSTEM_PROMPT + pageHint(opts.pageContext) + (opts.capabilityHint ?? "");
  const userPart = opts.appendUser ? userText.length : 0;

  // 历史候选（按时间正序，最多 MAX_TURNS 条）
  const candidates: HistoryRow[] = [];
  for (let i = history.length - 1; i >= 0 && candidates.length < MAX_TURNS; i--) {
    const row = history[i];
    if (row.role !== "user" && row.role !== "assistant") continue;
    candidates.unshift(row);
  }

  let evidence = [...opts.evidence];
  let evidenceText = evidence.length > 0 ? opts.renderEvidence(evidence) : "";
  let picked = [...candidates];
  let droppedEvidence = 0;

  // 统一预算：system + 本轮问题 + 历史 + 证据 ≤ CHAR_BUDGET
  const fits = () => system.length + userPart + textOf(picked) + evidenceText.length <= CHAR_BUDGET;

  // 1) 先丢最旧历史
  while (picked.length > 0 && !fits()) picked = picked.slice(1);

  // 2) 历史丢光仍超预算 → 从末尾缩减证据（编号保持连续）
  while (evidence.length > 0 && !fits()) {
    evidence = evidence.slice(0, -1);
    droppedEvidence += 1;
    evidenceText = evidence.length > 0 ? opts.renderEvidence(evidence) : "";
  }

  // 3) 极端情况：连 system + 问题都超预算 → 历史与证据全丢（本轮问题永不裁剪）
  if (!fits()) {
    picked = [];
    droppedEvidence += evidence.length;
    evidence = [];
    evidenceText = "";
  }

  const messages: ChatMessage[] = [
    { role: "system", content: system },
    ...picked.map((row) => ({ role: row.role as "user" | "assistant", content: row.content })),
    ...(opts.appendUser ? [{ role: "user" as const, content: userText }] : []),
    ...(evidenceText ? [{ role: "system" as const, content: evidenceText }] : []),
  ];

  const totalChars = messages.reduce((sum, message) => sum + message.content.length, 0);
  return {
    messages,
    evidenceMarkers: evidence.map((item) => item.marker),
    totalChars,
    droppedEvidence,
  };
}

function textOf(rows: HistoryRow[]): number {
  return rows.reduce((sum, row) => sum + row.content.length, 0);
}
