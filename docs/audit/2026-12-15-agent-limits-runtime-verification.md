# 小乐并发/额度：服务端真实行为与 help 语料对照（2026-12-15 收尾）

> 目的：确定性固定答案（`src/lib/knowledge/deterministic.ts` 的 `agent-concurrency`、
> `agent-daily-quota`）必须依据**真实服务端行为**，同时不违背授权 help 语料
> `E:\LEMO-frozen\docs\help\agent-limits.md`。本文件记录核对结果与两者差异。
> 只读代码核对，未调用模型、未发起真实请求。

## 1. 证据来源（均为仓库内既有实现）

| 行为 | 代码位置 | 关键实现 |
| --- | --- | --- |
| 单账号并发 1 | `src/app/api/agent/chat/route.ts` | 同步预占槽位；`(perUser.get(uid) ?? 0) >= 1` 即拒绝 |
| 全站并发 2 | 同上 | `LEMO_AI_MAX_CONCURRENT`，缺省 2；`active >= MAX_CONCURRENT` 即拒绝 |
| 忙时提示 | 同上 | 两者都返回 **429** `小乐正在忙，稍等一下再问` |
| 同一请求重复提交 | 同上 | 同 `requestId` 仍在 in-flight → **409** `这条问题已经提交过了，请勿重复提交` |
| 个人日额度 20 | `backend/pb_hooks/agent.pb.js` | `LEMO_AI_DAILY_LIMIT` 缺省 20，超出 → **400** `今日提问额度已用完，明天再来找小乐` |
| 全站日额度 100 | 同上 | `LEMO_AI_GLOBAL_DAILY_LIMIT` 缺省 100，超出 → **400** `今日全站额度已用完，明天再来` |
| 日切口径 | 同上 | `new Date(Date.now() + 8h).toISOString().slice(0,10)`，固定 UTC+8 = 北京时间零点 |
| 额度结果透传 | `src/lib/agent/quota.ts` | PB 400 的 `error` 原样透传给 `/api/agent/chat`（状态 400） |
| 前端 requestId | `src/features/agent/agentStore.ts` | 每次发送新生成 `uid("req")`，所以“再点一次发送”走 429，不走 409 |

## 2. 与 help 语料的差异（以服务端真实行为为准）

1. help 语料写「同一账号同一时间只能有一个问题在回答，全站最多 2 个。忙的时候会提示稍等」——
   与真实行为一致；但真实 429 文案更具体：`小乐正在忙，稍等一下再问`。固定答案补上该文案。
2. help 语料没有写“同 `requestId` 重复提交返回 409”。这是**网络重试/双击幂等**路径，
   普通用户“再点发送”不触发（前端每次新 requestId 走 429），因此固定答案不写 409，避免误导。
3. help 语料没有写“额度用光后的具体提示”。真实个人闸 400 文案为
   `今日提问额度已用完，明天再来找小乐`，固定答案补上；全站闸文案不同，答案不混用。
4. help 语料标注「以下数字是站内默认配置；运营可能按负载调整，以实际提示为准」。
   真实实现支持 `LEMO_AI_DAILY_LIMIT` / `LEMO_AI_GLOBAL_DAILY_LIMIT` /
   `LEMO_AI_MAX_CONCURRENT` 调整，管理员不受额度闸限制，`agent_quotas` 可按账号覆盖
   （`dailyLimit=0` 视为无限）。因此固定答案继续保留“站内默认配置、以页面实际提示为准”的限定。
5. 固定答案仍受确定性规则的门槛约束：必须本轮最终注入 `docs/help/agent-limits.md`
   对应段落（`并发` / `每日额度`）且正文含事实词，否则回落模型，不凭记忆作答。
   `retrievalKeywords` 只改检索 query，不改变问题原文与评分。

## 3. 本次固定答案改前/改后

| 规则 | 改前 | 改后 |
| --- | --- | --- |
| `agent-concurrency` | 单账号 1 / 全站 2 / 忙时提示稍等 | 补“再点发送会被直接拦下 + 429 文案”，仍不写排队 |
| `agent-daily-quota` | 20 / 100 / 北京时间零点切日 | 补“额度用光后再提问被拒 + 真实 400 文案 + 零点恢复” |

两题答案的要点覆盖与 `forbidden_claims` 子串检查已固化在
`tests/lib/knowledge-deterministic.test.ts`；路由级零 Provider 调用断言在
`tests/lib/knowledge-route-integration.test.ts`。

## 4. 任务 C 判定：本次不加 `find_part_fits` 确定性预调度

结论：**不需要**。依据是“适配工具一次都没被调用”已经被提示词冲突完整解释，
现有证据不能证明工具循环或模型调度本身失效：

1. 复验运行的 `run.json` 记录 `meta.head = fbad099`。`src/lib/agent/prompts.ts` 在
   `fbad099` 的能力边界原文是：
   - `2. 你读不到站内的模型资料、改件库、帖子、展柜和制作进度…这些都是后面的计划，现在还没接上。`
   - `3. 被问到站内内容时，直接说现在查不了，请对方把链接、型号或改件编号发来…`
   提示词里**没有** `find_part_fits`（能力边界修复提交 `cf4b2da` 晚于 `fbad099`，
   提交时间 2026-12-15 03:44 +08，而复验 `startedAt` 为 2026-12-15 03:36 +08）。
2. 复验四道适配题的回答逐字复现了旧第 3 条：例如 rev-006「你把两个编号完整发来，
   我帮你一起查一下…」——用户已经在题面给出 15 位编号，模型仍按提示词要求反问。
   这说明“不调工具”是**遵循旧提示词**，不是工具不可用或模型不会调。
3. 工具调用链本身是通的：`orchestrator.ts` 第 0 轮就把 `TOOL_REGISTRY`（含
   `find_part_fits` 及调用意图 description）传给 provider；工具可异步、失败收敛为
   `tool_result`，四态返回已在隔离库实测正确（见复验结果 §2.4）。
4. 本轮修复后，基础提示词与 `NO_EVIDENCE_PROMPT` 中所有“站内内容查不了 / 型号兼容性
   查不到”的旧句都已删除，改为“给出机体/改件标识时先调 find_part_fits”。在没有新的
   真实调用证据表明模型仍不调工具之前，增加服务端预执行会引入身份判定与重复查询风险，
   违背“不得猜身份、只执行一次”的最小改动原则。

**需要真实调用才能确认的点**：修复后的提示词 + 同一小模型（`glm-4.7-flashx`）下，
适配题是否会在首轮就调用 `find_part_fits`。这需要授权凭据与隔离库复验（1 题 1~2 次
Provider 调用），本轮按约束不调用生成模型。

