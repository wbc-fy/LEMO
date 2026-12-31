/**
 * 各供应商的默认 baseUrl / 模型（单一来源；适配器与诊断共用）。
 *
 * 单独成文件的原因：`providers/index.ts` 需要默认值，但测试会用 `vi.mock` 替换
 * 某个适配器模块；若从被 mock 的适配器里再取常量，静态命名导入会直接失败。
 */
export type AgentProviderName = "zhipu" | "deepseek";

export const SUPPORTED_PROVIDERS: readonly AgentProviderName[] = ["zhipu", "deepseek"];

export const PROVIDER_DEFAULTS: Record<AgentProviderName, { baseUrl: string; model: string }> = {
  zhipu: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4.7-flash" },
  /* 2026-12-15 迁移：DeepSeek 官方 OpenAI 兼容入口；模型 id 以开放平台实际可用列表为准。 */
  deepseek: { baseUrl: "https://api.deepseek.com", model: "deepseek-flash" },
};

export function providerDefaults(name: AgentProviderName): { baseUrl: string; model: string } {
  return PROVIDER_DEFAULTS[name];
}

export function isAgentProviderName(value: string): value is AgentProviderName {
  return (SUPPORTED_PROVIDERS as readonly string[]).includes(value);
}
