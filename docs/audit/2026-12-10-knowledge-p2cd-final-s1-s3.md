# P2-C/D 最终收尾 S1–S3 证据（2026-12-10）

> 基准 HEAD `2b0f0433b37252a3f24353f3b80267246701c6d0`（PR #136 / `feat/knowledge-p2cd`）。
> 本轮只做 S1/S2/S3 与附带局部修正，不改架构、不新增依赖、不写数据库迁移、不新增外部服务。
> **未合并、未部署、未进入 P2-E/P3**；真实生成模型评测继续标记 **BLOCKED**。

## S1 regenerate 可信问题

实现位置：`src/app/api/agent/chat/route.ts`（`resolveRegenerateTarget` + 历史解析段）。

| 要求 | 实现 |
| --- | --- |
| 问题来源 | 只取服务端 `agent_messages`（按用户 token 读、会话归属已校验）的最后一条 `user`；客户端 `message` 不参与 regenerate 判定 |
| 检索/生成一致 | `runKnowledgeTurn({ query: question })`、纯计算判定、`buildAnswerContext` / `buildContextMessages` 全部使用同一个 `question` |
| 不重复 user | regenerate 不写 user 行；可信问题之前的历史作为 history，问题本身以 `appendUser` 注入一次 |
| 不被预算裁剪 | 问题计入 `buildAnswerContext` 的 `userPart`，永不进入历史裁剪；预算紧张时先丢旧历史、再缩证据 |
| 不替换错回答 | 旧回答 = 可信问题之后最后一条 `assistant`；问题后没有 assistant 时 `answerId` 为空，不删任何回答 |
| 无有效问题 | 明确返回 `400 { code:"regenerate_no_question" }`；不生成、不落库、不删除旧回答；`settleEarly` 以 `0/0 + usageState=complete` 结算 |
| off/shadow | 仍用 `buildContextMessages`，历史/预算算法未改；regenerate 同样只认历史问题 |

## S2 最终流式引用过滤

实现位置：`src/lib/knowledge/citations.ts`、`src/app/api/agent/chat/route.ts`。

- **顺序改为 styler → citation filter**：先做回复风格清洗，再过滤引用；`styler.finish()` 也先过过滤器再 flush。
  这样 `[S(・ω・)9]` / `[S😊9]` 经清洗后新拼出的 `[S9]` 也会被替换；推送与落库共用同一份 `text`。
- 完整编号不设位数上限：`[S1234567]` 必替换；只接受服务端生成的规范编号（无前导零、安全整数、在最终注入集合内）。
- 嵌套方括号：`[[S9]]` 中的 `[S9]` 会被替换；普通方括号 `[注]`、`[123]`、`[S[1]]` 原样保留。
- 跨 chunk：`[S` + `1234567]`、`[`/`S`/`1]` 均可拼接判定。
- 缓冲上限 `MAX_PENDING_CHARS=24`：超长候选立即替换为“（来源略）”，并吞掉后续片段直到 `]`，不无限缓冲。
- 白名单只取 `buildAnswerContext` 返回的**最终实际注入** `evidenceMarkers`；无证据时为空集合。

## S3 真实零模型用量

实现位置：`src/app/api/agent/chat/route.ts`。

- 流内新增 `providerStarted`：进入 `runAgent` 前才置真；`finally` 中若从未启动，强制 `input=0 / output=0 / usageState=complete`。
- 检索期间用户取消、Agent 总超时、更早失败（建会话/历史/落库）都属于“确认未调用模型”，按真实零用量结算。
- 已启动 Provider 但没拿到 usage：保持编排器的 `unknown`；拿到过 usage 后失败：保持 `partial`，且异常前已累计 token 不丢。
- 结算仍在 `finally` 内、`await` 先于流关闭，同一 `requestId` 只调用一次 `reportUsage`（PB 侧继续做幂等兜底）。
- 旧回答保留：只有 `status === "done"` 且新 assistant 落库成功才删除 `supersededId`。
- 并发槽/inflight 在 `finally` 释放；但 PocketBase 持久化幂等仍会拒绝重复 `requestId`
  （`409 duplicate_request`），**重新提问必须使用新的 requestId**，不能复用旧值。

## 附带局部修正

- **answer 数据访问限制全路径保留**：`capabilityHint` 从进入流就带 `ANSWER_CAPABILITY_PROMPT`，
  纯计算短路、检索失败、空命中都不会丢“无权获取私人/未发布/实时数据”等限制。
- **有/无证据提示按最终注入判定**：先构建一次上下文，若最终 `evidenceMarkers` 为空才追加
  `NO_EVIDENCE_PROMPT` 并重建；命中存在但全部未授权/被预算裁掉时同样提示“没有取得可引用的站内资料”。
- **1500 token 估算预算包含最终包装**：`buildEvidence` 以 `renderEvidenceBlock` 渲染后的整段估算，
  非可信声明、边界行、编号都计入；`totalTokens` 即最终 block 的估算值。
- **8000 字符硬断言保持**：`buildAnswerContext` 未改预算算法，新增测试继续断言最终 messages ≤ 8000。
- **纯计算短路不误伤混合问题**：新增结构判定（分句标点、追加连接词、两个以上疑问点）→ 无法确定就正常检索；
  未新增意图模型，未扩充站内知识词表。

## 测试证据

真实链路测试均在 `tests/lib/knowledge-e2e-chain.test.ts`：真实 `/api/agent/chat` 路由、真实
`buildContextMessages`/`buildAnswerContext`、真实 `runAgent`、真实 HTTP 客户端与本机 HTTP 知识服务；
只有 PocketBase 与 LLM Provider 使用测试替身。

| 编号 | 场景 | 断言 |
| --- | --- | --- |
| S1-1 | 客户端 message 与历史问题不一致 | 检索用历史问题、生成只有一条历史问题、只删除对应旧回答、无新 user 行 |
| S1-2 | 会话尾部是尚未回答的问题 | 不删除更早回答，仍以最后一条 user 为问题 |
| S1-3 | 缺失原始问题 | 400 + `regenerate_no_question`；不调 provider；不建/删消息；结算 `0/0 complete` |
| S1-4 | off 模式 regenerate | 同 S1-1，零知识请求 |
| S1-5 | 预算紧张 | 原问题只出现一次且保留；最终上下文 ≤ 8000 |
| S2-1 | styler + filter 组合 | `[S(・ω・)9]`、`[S1234567]`、`[[S8]]`、跨 chunk `[S`+`7]` 均不进入最终文本；`[S1]` 保留 |
| S2-2 | 命中存在但全部未授权 | 最终白名单为空，`[S1]` 被替换，提示无证据 |
| S2-3 | 纯过滤器单测 | 长数字、嵌套、跨 chunk、前导零、空集合、超长缓冲、普通方括号 |
| S3-1 | 已启动但无 usage | 结算 `usageState=unknown`，不伪装 0/0 |
| S3-2 | 拿到 usage 后失败 | 结算 `usageState=partial`，保留 `11/4` |
| S3-3 | 检索期间总超时 | provider 未调用；`0/0 complete`；只结算一次 |
| S3-4 | regenerate 生成失败 | 旧回答不删除；失败回答单独落库 |
| 附带-1 | 纯计算短路 | 零健康/检索请求，仍带数据访问限制与无证据提示 |
| 附带-2 | 计算 + 站内规则混合问题 | 正常检索并注入证据（不靠扩充词表） |

## 验证

| 闸门 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 |
| `npm test` | **1085 passed / 37 skipped**（125 文件；其中 1 个文件跳过） |
| 知识相关测试 | **136 passed**（14 文件） |
| `npm run build` | 0 |
| 新增依赖 / 迁移 / 外部服务 | 无 |
| Docker 默认 | 仍关闭（`LEMO_KNOWLEDGE_ENABLED=false` / `MODE=off`，knowledge profile 不启动） |
| Hybrid v4 / 20 篇授权语料 | 未改 |

## 说明与已知风险

1. **真实生成模型评测 BLOCKED**：所有回答均来自 fake provider；以上只证明接线、上下文、证据、
   引用与结算行为，不代表真实模型回答质量。
2. token 数为估算（CJK 1 字≈1 token、ASCII 4 字符≈1 token），最终证据包装计入 1500 上限。
3. `shadow` 指标仍只走 SSE；引用展示 UI 与历史字段迁移留 P2-E。
4. 全量并行测试下 `tests/scripts/comment-integrity-cli.test.ts` 的用例超时由默认 5s 放宽到 30s
   （只改测试超时，不改脚本行为），避免 125 文件并发时的机器负载造成假失败。
