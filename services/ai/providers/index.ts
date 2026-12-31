import "server-only";

import { PROVIDER_DEFAULTS, SUPPORTED_PROVIDERS, type AgentProviderName } from "./defaults";
import { createDeepSeekProvider } from "./deepseek";
import type { AgentProvider } from "./types";
import { zhipuProvider } from "./zhipu";

/**
 * 生成模型供应商选择（2026-12-15，DeepSeek 迁移）。
 *
 * 口径：
 * - `LEMO_AI_PROVIDER` 显式决定用谁；**未设置时保持历史默认 `zhipu`**，
 *   避免"没改环境变量的部署被静默换模型"（迁移通过 `.env`/compose 显式切换，可一键回滚）。
 * - 未知取值一律 fail-closed 抛错：不静默回落到某个供应商（否则会悄悄烧另一家的钱）。
 * - DeepSeek 适配器内部恒为"无回落"；智谱保留历史回落能力但需要显式配置回落模型。
 */

export { PROVIDER_DEFAULTS, SUPPORTED_PROVIDERS, providerDefaults, type AgentProviderName } from "./defaults";
export { isAgentProviderName } from "./defaults";

/** 未设置/空串 = 历史默认 zhipu；非空但不认识 = 配置错误（返回 null，由调用方 fail-closed）。 */
function normalize(raw: string): AgentProviderName | null {
  const value = raw.trim().toLowerCase();
  if (!value) return "zhipu";
  return (SUPPORTED_PROVIDERS as readonly string[]).includes(value) ? (value as AgentProviderName) : null;
}

export type ProviderResolution =
  | { ok: true; name: AgentProviderName; provider: AgentProvider; defaults: { baseUrl: string; model: string } }
  | { ok: false; reason: string };

/** 纯解析（不抛错）：诊断与测试用，便于把"配置错误"当数据返回而不是异常。 */
export function resolveProvider(
  env: Record<string, string | undefined> = process.env,
): ProviderResolution {
  const raw = env.LEMO_AI_PROVIDER ?? "";
  const name = normalize(raw);
  if (!name) {
    return {
      ok: false,
      reason: `不支持的模型供应商 LEMO_AI_PROVIDER=${raw.trim()}（仅支持 ${SUPPORTED_PROVIDERS.join(" / ")}）`,
    };
  }
  const provider = name === "deepseek" ? createDeepSeekProvider(env) : zhipuProvider;
  return { ok: true, name, provider, defaults: PROVIDER_DEFAULTS[name] };
}

/** 请求路径用：配置非法时抛错（fail-closed），由调用方按 503 处理。 */
export function resolveAgentProvider(
  env: Record<string, string | undefined> = process.env,
): { name: AgentProviderName; provider: AgentProvider; defaults: { baseUrl: string; model: string } } {
  const resolved = resolveProvider(env);
  if (!resolved.ok) throw new Error(resolved.reason);
  return { name: resolved.name, provider: resolved.provider, defaults: resolved.defaults };
}

/** 只读名称（未配置 = zhipu 历史默认；非法值原样返回给调用方判断，不静默改写）。 */
export function resolveProviderName(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.LEMO_AI_PROVIDER ?? "").trim();
  return raw || "zhipu";
}
