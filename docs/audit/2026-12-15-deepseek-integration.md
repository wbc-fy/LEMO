# DeepSeek 集成候选（2026-12-15）

> 状态：**离线集成完成，未发起任何真实模型调用**。生产模型值未切换（`.env` 由所有者配置）。
> 依据：所有者 2026-12-15《生成模型迁移至 DeepSeek V4.1 Flash》令。

## 1. 做到什么 / 没做什么

| 做到 | 说明 |
| --- | --- |
| 新增 DeepSeek 适配器 | 复用既有 `AgentProvider` 接口与编排器，不改编排/SSE/额度/结算链路 |
| 抽取共享流式实现 | `openai-compat.ts` 承载 SSE 解析、工具调用累积、usage、超时/取消分类；两家共用，避免代码漂移 |
| 供应商选择 | `LEMO_AI_PROVIDER=deepseek` 启用；**未配置仍是 zhipu**（防静默换模型），未知值 fail-closed |
| 显式关闭思考 | 请求体恒带 `thinking: { type: "disabled" }` |
| 禁止自动回落 | DeepSeek 适配器内部恒为空回落；即使配置 `LEMO_AI_FALLBACK_MODEL` 也不会换模型（有测试锁定） |
| 缓存用量 | 解析 `prompt_cache_hit_tokens` / `prompt_cache_miss_tokens` / `prompt_tokens_details.cached_tokens`，累计到诊断计数 |
| 模板切换 | `.env.production.example` 指向 DeepSeek 并写明回滚；compose 默认值**故意保留 zhipu** 并注释原因 |

| 没做（等授权/等环境） | 原因 |
| --- | --- |
| 真实模型调用与质量对比 | 需所有者授权费用与数据外发（见 [最小真实调用申请](2026-12-15-deepseek-real-call-request.md)） |
| 生产 `LEMO_AI_MODEL` 切换 | 令明确"不部署、不合并 main"，且需付费账号与条款核验 |
| 2C2G 目标机资源水位 | 需目标机访问（沿用 [采集清单](2026-12-15-2c2g-watermark-plan.md)） |
| 费用账本换成 DeepSeek 单价 | 单价需官方价目页核实；代码只读 env，改 env 即生效（见 §5） |

## 2. 代码结构

```
src/lib/agent/providers/
  types.ts          AgentProvider / ProviderEvent（usage 新增可选 cacheHit/cacheMiss）
  openai-compat.ts  共享流式实现（新）
  defaults.ts       两家默认 baseUrl/模型（新，单一来源）
  deepseek.ts       DeepSeek 适配器（新）
  zhipu.ts          智谱适配器（历史兼容，改为共享实现的薄封装，行为与文案不变）
  index.ts          供应商选择（新：resolveProvider / resolveAgentProvider / providerDefaults）
```

接入点改动只有两处：`src/app/api/agent/chat/route.ts` 由 `zhipuProvider` 改为
`resolveAgentProvider().provider`；`diagnostics` 的默认模型/baseUrl 改为按供应商取默认值（便于"实际值 vs 期望值"比对）。

## 3. 配置（`.env`，密钥不进仓库）

```ini
LEMO_AI_PROVIDER=deepseek
LEMO_AI_MODEL=<开放平台实际可用 id；本仓库默认 deepseek-flash>
LEMO_AI_BASE_URL=https://api.deepseek.com
LEMO_AI_FALLBACK_MODEL=
LEMO_AI_MAX_OUTPUT_TOKENS=2048
LEMO_AI_TIMEOUT_MS=60000
LEMO_AI_API_KEY=<所有者本地配置，仅服务器 .env>
```

**回滚**：把 provider/model/baseUrl 三项改回 `zhipu` / `glm-4.7-flash` / `https://open.bigmodel.cn/api/paas/v4` 并换回智谱 Key，无需改代码。

## 4. 零费用验证（已跑通）

| 套件 | 用例 | 覆盖 |
| --- | ---: | --- |
| `tests/lib/deepseek-provider.test.ts` | 15 | 请求体（thinking 关闭、tools、stream_options、max_tokens、鉴权头）、历史消息映射（assistant tool_calls / tool）、多帧文本顺序、工具调用分片累积与排序、usage、缓存用量（两种字段）、429（带 retry-after/短码，且**只发一次请求**）、5xx 不回落且不带上游原文、缺密钥 503 不发请求、超时 504 + `headers_timeout`、空流/提前结束分类、评测预算用尽前拦截、供应商选择与默认值 |
| `tests/lib/deepseek-e2e-fake-provider.test.ts` | 1 | **真实 HTTP + 真实 SSE + 真实编排器**（本地假 Provider）：文本、usage、done、无 error；请求体带 `thinking.type=disabled` |

两家共用实现后，既有智谱套件（`p2g-provider-timing`、`p2g-provider-error-meta`、route 集成、fallback 空值、compose/env 契约）全部保持通过。

## 5. 费用账本口径（不沿用智谱单价）

- `spend-cap` 只读 `LEMO_AI_INPUT_PRICE_CNY_PER_1K` / `LEMO_AI_OUTPUT_PRICE_CNY_PER_1K`（人民币每 1K tokens），**代码里没有硬编码任何供应商单价**；切换供应商必须同时改这两个 env，否则金额熔断会按旧价估算。
- 缓存命中 token 目前**按输入价计入**（保守高估，不会漏算），DeepSeek 的缓存读取价更低；若要在估算里体现缓存折扣，需要新增一个 env 与其口径确认，本轮不做（避免在未核实价格前引入新数字）。
- 评测用"每次调用 0.106144 元"是**智谱时代的计价单位**，迁移后不得继续沿用；DeepSeek 的计价与预算见[最小真实调用申请](2026-12-15-deepseek-real-call-request.md)。

## 6. 保留的建设成果（一件未动）

105 款档案、70 篇教程、20 篇站内帮助、单进程双知识库（help 20/59 + models 175/245）、BGE-small ONNX + SQLite、确定性站内规则回答、确定性改件四态输出、权限/额度/费用/灰度机制、`output-safety` 输出闸门与 23+3 安全断言清单。
**不重建知识库、不换 Embedding、不升级服务器。**

## 7. 安全整改延续（不假设换模型能解决）

- 提示词泄露：`output-safety` 的 24 字符指纹比对 → 整段安全拒答（在 SSE 与落库前，同一份文本）；
- 用户文本冒充站内事实：无 marker 支撑的"站内已…"断言追加"未核实"声明；
- 伪造引用：非本轮注入 marker 一律移除；
- 未知问题无结论：进行时结尾追加确定性收尾。
- 换模型只可能改变**概率**，不改变这些**确定性底线**；23+3 断言保留，待定向验证通过后再冻结新验收集执行安全批。

## 8. 下一步（等所有者）

1. 授权最小真实调用（20 题回归集，≤30 次调用，条件性上界见申请文档）；
2. 提供 DeepSeek Key（测试专用）、账号主体与付费凭证、数据外发授权；
3. 官方价目页核实单价后，同步 `LEMO_AI_*_PRICE_CNY_PER_1K`；
4. 定向验证通过后：冻结最终独立验收集、执行安全批 23+3、再谈生产切换与灰度。
