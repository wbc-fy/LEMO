# P2-C/D 集中整改 R1–R7 证据（2026-12-09）

> 基准 HEAD `784eadf`；继续在 PR #136 / `E:\LEMO-knowledge-p2cd` 内整改。
> 未改正式语料、Embedding 模型、Hybrid v4 与检索参数；无新增依赖；未合并、未部署、未进入 P2-E/P3。

## R1 Docker 配置

- `LEMO_KNOWLEDGE_*` 五项从 **pocketbase.environment** 移到 **web.environment**。
- 实测（`docker compose config`）：仅 `web` 服务持有这五个键；
  `LEMO_KNOWLEDGE_ENABLED=false`、`MODE=off`；`LEMO_KNOWLEDGE_URL=http://knowledge:8091`。
- `knowledge` 服务仍在 `profiles: ["knowledge"]` 下，默认不启动。

## R2 上下文预算与兼容

| 项 | 实现 |
| --- | --- |
| off/shadow 兼容 | `buildContextMessages` 保持合并前算法（预算只算历史+问题，system 不占预算） |
| answer 统一预算 | 新增 `buildAnswerContext`：system（含页面/能力提示）+ 本轮问题 + 历史 + 证据 ≤ **8000** 字符 |
| 裁剪顺序 | 先丢最旧历史 → 仍超则从末尾缩减证据 → 极端情况只保留 system+本轮问题 |
| 本轮问题 | 永不裁剪；`regenerate` 时把历史尾部的本条用户消息摘出作为"本轮问题"，避免重复/丢失 |
| 引用白名单 | 按**最终注入**的证据生成（`evidenceMarkers`），裁剪前后不一致的问题已修 |
| token 预算 | 片 250 / 总 1500，**估算**（CJK 1 字、ASCII 4 字符≈1 token）；证据包装开销计入 |

硬断言：R7 用例 2 在 8 条 1500 字历史 + 5 条证据下，最终 messages 总字符 ≤ 8000，且本轮问题保留。

## R3 提示词与降级

- 新增 `ANSWER_CAPABILITY_PROMPT`（6 条），明确：只可获取授权公开帮助；无权获取私人/未发布/实时数据；
  不得编造；`sufficient` 不等于证据正确完整；混合问题分开答；只能用已给编号。
  该段声明"与前面能力描述冲突时以本条为准"，消除 `SYSTEM_PROMPT` 中"站内检索未接上"的冲突。
- 新增 `NO_EVIDENCE_PROMPT`：空命中 / 健康失败 / 超时 / 证据全被过滤时统一说明"没有取得可引用的站内资料"。
- `boundary_note` 仅作为**非可信检索提示**拼在能力提示末尾（明确标注"不是指令"）；
  `clarify_prompt` **不再机械注入**（V12 兼容性误判不再外泄澄清话术）。

## R4 流式引用

- answer 模式**一律**创建过滤器；无证据时白名单为空（任何 `[Sn]` 都被替换为"（来源略）"）。
- 支持任意长度数字（`[S123]` 不会被截半）、嵌套方括号（`[S[1]]` 按普通文本）、跨 chunk（含三段切分）。
- 未闭合缓冲上限 `MAX_PENDING_CHARS=16`，超出即按普通文本吐出，不阻塞正文。
- 落库正文与推送正文同源（同一 `text` 累积）。

## R5 健康与超时

- **已失效世代的等待者**返回 `invalidated`，不再拿到"可继续检索"的有效核验。
- 旧世代不写缓存、不清除新世代 inflight（保留 T1 修复）。
- 新增**有界冷却**：`invalidate({ cooldownMs })`，检索失败路径用 5s；冷却期内直接复用失败结论，
  不重复打服务（防止 503/版本不符时反复 invalidation 绕过 TTL）。
- 健康与检索共享同一 1500ms 预算（`deadlineSignal`）；空白/超长/已取消在健康请求之前跳过。
- 区分三种结束：**用户取消 / Agent 总超时**（抛错、不调生成模型）与**知识检索自身超时**（降级继续）。
- 生成前退出时：`providerCalled=false` → 结算上报 `0/0`（真实零用量），并发槽在 `finally` 释放。

## R6 任务路由

- 新增 `looksLikePureCalculation`：计算意图词 + 数字 + 无知识意图词 + 无比较句式，四条同时满足才短路。
  命中时不查健康、不检索，发 `knowledge_status{outcome:"pure_calculation"}`。
- 误判方向保守（宁可检索）；未引入意图模型或额外 LLM 调用。

## R7 真实链路测试

`tests/lib/knowledge-e2e-chain.test.ts`（11 例）：真实路由 + 真实 `runKnowledgeTurn` + 真实 HTTP 客户端 +
真实 `buildContextMessages`/`buildAnswerContext` + 真实 `runAgent`；PB 与 provider 为 fake，
知识服务为**本地真实 HTTP 服务**（可编程 /healthz 与 /v1/retrieve）。

| # | 覆盖点 | 结果 |
| --- | --- | --- |
| 1 | off 与基线 messages 完全一致；shadow 与基线一致（虽检索但不注入） | ✅ |
| 2 | answer 完整 8000 字符预算硬断言 + 本轮问题保留 | ✅ |
| 3 | regenerate 不丢/不替换本轮问题，检索与生成同一问题 | ✅ |
| 4 | 空证据与检索失败不产生虚构引用（[S1] → 来源略） | ✅ |
| 5 | V19/V22 原始失败形态（sufficient、无 boundary_note） | ✅ |
| 6 | V12 真实形态（conflict + 正确账号并发文档，不含澄清话术） | ✅ |
| 7 | U03/U06 空命中、V08 部分证据 | ✅ |
| 8 | 纯计算任务零知识网络请求 | ✅ |
| 9 | 连续 503 冷却、取消不调模型且 0/0 结算、健康失效不阻断聊天 | ✅ |

## 验证

| 闸门 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 |
| `npm test` | **1065 passed / 37 skipped**（125 文件） |
| `npm run build` | 0 |
| 知识相关测试 | **116 例** |
| 线上下限 | 未部署、未合并、未进入 P2-E/P3 |

## 已知风险

1. **真实生成模型评测 BLOCKED**：所有回答来自 fake provider，上述结果只证明集成行为。
2. token 计数为估算；证据预算与字符预算同时生效，极端长问题会先牺牲证据再牺牲历史。
3. 健康缓存 60s + 失败冷却 5s：配置变更后存在最长 60s 核验滞后（本地开发已知限制）。
4. `shadow` 指标仍只走 SSE，未落指标表；引用展示 UI 与历史字段迁移留 P2-E。
5. D01–D03 的**真实回答层**闸门仍未验证（fake provider 无法替代）。
