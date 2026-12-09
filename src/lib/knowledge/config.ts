import "server-only";

/**
 * 知识服务接入配置（P2-B）。
 *
 * 三条铁律：
 * 1. **默认全关**：`LEMO_KNOWLEDGE_ENABLED` 不为 `"true"` 时一律 `off`，不发起任何网络请求。
 * 2. **URL 只来自可信服务端配置**：只读 `LEMO_KNOWLEDGE_URL`，绝不接受请求方传入的地址；
 *    只允许 http/https，且拒绝带用户信息的 URL。
 * 3. **模式显式**：`off` / `shadow` / `answer`，未知值一律降级为 `off`（fail closed）。
 */

export type KnowledgeMode = "off" | "shadow" | "answer";

export type KnowledgeConfig = {
  enabled: boolean;
  mode: KnowledgeMode;
  /** 已规范化的服务根地址（无尾部斜杠）；mode=off 时为 null */
  baseUrl: string | null;
  timeoutMs: number;
  topK: number;
  /** 证据总预算（token），与知识服务内部预算一致 */
  maxEvidenceTokens: number;
};

const DEFAULT_TIMEOUT_MS = 1500;
const DEFAULT_TOP_K = 5;
const DEFAULT_MAX_EVIDENCE_TOKENS = 1500;
const MIN_TIMEOUT_MS = 200;
const MAX_TIMEOUT_MS = 10_000;
const MAX_TOP_K = 10;

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  const rounded = Math.floor(value);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

/** 解析并校验服务地址：只接受 http/https 绝对地址，且不得含凭据。 */
export function parseKnowledgeUrl(raw: string | undefined): string | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!url.hostname) return null;
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path}`;
}

/** 从 env 解析配置；`mode` 未知或地址非法时降级为 `off`。 */
export function resolveKnowledgeConfig(
  env: Record<string, string | undefined> = process.env,
): KnowledgeConfig {
  const enabledFlag = env.LEMO_KNOWLEDGE_ENABLED === "true";
  const rawMode = (env.LEMO_KNOWLEDGE_MODE ?? "off").trim().toLowerCase();
  const requested: KnowledgeMode =
    rawMode === "shadow" || rawMode === "answer" ? (rawMode as KnowledgeMode) : "off";

  const baseUrl = parseKnowledgeUrl(env.LEMO_KNOWLEDGE_URL);
  const timeoutMs = clampInt(env.LEMO_KNOWLEDGE_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS);
  const topK = clampInt(env.LEMO_KNOWLEDGE_TOP_K, DEFAULT_TOP_K, 1, MAX_TOP_K);

  // 未启用、或模式需要服务地址但地址缺失/非法 → 一律 off（fail closed）
  const active = enabledFlag && baseUrl !== null && requested !== "off";

  return {
    enabled: active,
    mode: active ? requested : "off",
    baseUrl: active ? baseUrl : null,
    timeoutMs,
    topK,
    maxEvidenceTokens: DEFAULT_MAX_EVIDENCE_TOKENS,
  };
}

/** 供调用方判断是否需要走检索（off 时连函数都不必进）。 */
export function isKnowledgeActive(config: KnowledgeConfig): boolean {
  return config.enabled && config.mode !== "off" && config.baseUrl !== null;
}
