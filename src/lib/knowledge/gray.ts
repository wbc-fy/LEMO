import { createHash } from "node:crypto";
import "server-only";

import type { KnowledgeMode } from "./config";

/**
 * P2 生产灰度：按账号稳定分流（2026-12-14 生产整改）。
 *
 * 为什么必须稳定：同一账号第一次命中 answer、第二次被分到 off，会出现
 * "这轮有引用、下轮没引用"的随机体验，指标也无法按 cohort 归因。
 * 因此用 `sha256(salt:uid) % 100` 做确定性桶号，**不依赖随机数、不依赖请求顺序**。
 *
 * 边界：
 * - 只影响 `answer` 模式；`off` / `shadow` 完全不看灰度（shadow 仍可按全量观察）。
 * - allowlist 优先于百分比：紧急放行指定内部账号不要求改百分比。
 * - 未登录（uid 为空）一律拒绝进入灰度；chat 路由本身已要求登录，这里只做兜底。
 * - 百分比非法（非数字）按 0 处理（fail closed），避免拼写错误把全量用户放进新链路；
 *   未设置/空值 = 100（保持启用 answer 前的既有行为）。
 */

export const DEFAULT_GRAY_PERCENT = 100;

export const GRAY_COHORTS = [
  "allowlist",
  "percent",
  "denied",
  "not_applicable",
  "unauthenticated",
] as const;

export type KnowledgeGrayCohort = (typeof GRAY_COHORTS)[number];

export type KnowledgeGrayConfig = {
  /** 0–100；100 = 全部账号，0 = 仅 allowlist */
  percent: number;
  /** PB users.id 精确匹配；逗号/分号/空白分隔 */
  allowlist: string[];
  /** 稳定哈希盐；生产建议必填，上线后不要随意改 */
  salt: string;
  saltConfigured: boolean;
};

export type KnowledgeGrayDecision = {
  inGray: boolean;
  denied: boolean;
  cohort: KnowledgeGrayCohort;
};

function parsePercent(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_GRAY_PERCENT;
  const text = raw.trim();
  if (!text) return DEFAULT_GRAY_PERCENT;
  const value = Number(text);
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.floor(value)));
}

function parseAllowlist(raw: string | undefined): string[] {
  const seen = new Set<string>();
  for (const token of (raw ?? "").split(/[\s,;]+/)) {
    const uid = token.trim();
    /* 生产 PB id 是 15 位字母数字；放宽到下划线/连字符只为兼容测试与未来 id 形态，
       同时挡住误粘进来的引号、换行和整段 JSON。 */
    if (/^[A-Za-z0-9_-]{1,64}$/.test(uid)) seen.add(uid);
  }
  return [...seen];
}

export function resolveKnowledgeGrayConfig(
  env: Record<string, string | undefined> = process.env,
): KnowledgeGrayConfig {
  const salt = (env.LEMO_KNOWLEDGE_GRAY_SALT ?? "").trim();
  return {
    percent: parsePercent(env.LEMO_KNOWLEDGE_GRAY_PERCENT),
    allowlist: parseAllowlist(env.LEMO_KNOWLEDGE_GRAY_ALLOWLIST),
    salt,
    saltConfigured: salt.length > 0,
  };
}

/** 稳定桶号 0–99：`sha256(salt:uid)` 按字节取模（与把整个十六进制串转大整数取模等价）。 */
export function grayBucket(salt: string, uid: string): number {
  const digest = createHash("sha256").update(`${salt}:${uid}`, "utf8").digest();
  let remainder = 0;
  for (const byte of digest) remainder = (remainder * 256 + byte) % 100;
  return remainder;
}

export function evaluateKnowledgeGray(input: {
  mode: KnowledgeMode;
  uid: string;
  config: KnowledgeGrayConfig;
}): KnowledgeGrayDecision {
  /* 只影响 answer：shadow 是"全量检索、只记指标不注入"，不应被灰度缩小观察面。 */
  if (input.mode !== "answer") {
    return { inGray: true, denied: false, cohort: "not_applicable" };
  }

  const uid = (input.uid ?? "").trim();
  if (!uid) {
    return { inGray: false, denied: true, cohort: "unauthenticated" };
  }
  if (input.config.allowlist.includes(uid)) {
    return { inGray: true, denied: false, cohort: "allowlist" };
  }

  const bucket = grayBucket(input.config.salt, uid);
  if (bucket < input.config.percent) {
    return { inGray: true, denied: false, cohort: "percent" };
  }
  return { inGray: false, denied: true, cohort: "denied" };
}
