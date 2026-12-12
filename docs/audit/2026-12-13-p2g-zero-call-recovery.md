# P2-G 零调用中止的显式恢复机制（2026-12-13）

> 目的：只允许**"前次请求根本没打到模型"**的中止子批在所有者显式授权后重跑一次；
> 不得用于任何已经产生模型调用的失败样本。仅用 fake provider / 离线数据验证。

## 1. 为什么需要

`A-off-r1-s2` 的首个请求在**额度闸门**被 400 拒绝（PocketBase 日额度仍为默认 20），
Provider 调用 **0 次**、费用 **0 元**、没有任何模型回答。但账本里已留下该子批的 0 调用记录，
既有的 `checkSubBatchReuse` 会阻止同子批再次执行。直接删记录或重置账本都会破坏审计链，
所以新增一个**最小、可审计、一次性**的恢复授权机制。

## 2. 机制（`scripts/p2g-eval-runner.mjs`）

### 2.1 授权文件

```json
{
  "batchId": "p2g-formal-flashx",
  "subBatchId": "A-off-r1-s2",
  "abortedRunId": "20261212190852-f0a0",
  "scope": "once",
  "authorizedBy": "owner",
  "authorizedAt": "2026-12-13T03:00:00+08:00",
  "abortedResultPath": "<原中止结果 JSON 路径>"
}
```

运行时通过 `--recover <授权文件>` 显式传入；文件本身计算 SHA-256，写入账本与新结果，便于事后核对。

### 2.2 必须同时满足（任一不满足即 BLOCKED，零调用）

| 校验 | 失败码 |
| --- | --- |
| 授权含 `abortedRunId`、`scope=once`、授权人与授权时间 | `recovery_run_id_missing` / `recovery_scope_invalid` / `recovery_authorization_incomplete` |
| 授权子批 = 冻结清单子批 | `recovery_subbatch_mismatch` |
| 账本存在该 `abortedRunId` 记录 | `recovery_run_missing` |
| 原记录 **Provider 调用数 = 0** | `recovery_not_zero_call` |
| 原记录已按 **server_delta** 结算且 `callsConfirmed=true` | `recovery_not_server_delta` / `recovery_settlement_unconfirmed` |
| 原始异常记录存在、`stop.reason=incomplete_response`、`completed=0` | `recovery_evidence_missing` / `recovery_evidence_not_aborted` / `recovery_evidence_claims_completed` |
| 原请求**没有模型回答**、也没有任何 provider 调用计数 | `recovery_evidence_has_answer` / `recovery_evidence_had_calls` |
| 该授权**未被消费过** | `recovery_already_consumed` |

`checkSubBatchReuse` 只在"该子批历史记录恰好是这条零调用中止"时才放行；
若存在任何非零调用的历史记录 → `recovery_conflicts_with_completed_run`。

### 2.3 账本

- **只追加**：新增一条恢复运行记录（含 `recovery.abortedRunId` 与授权指纹）；
- 原中止记录**保留**，仅追加 `recoveredBy` / `recoveredAt` / `recoveryAuthorizationSha256` 标注；
- 不删除、不覆盖、不重置，`used` 继续累加。

## 3. 汇总（`scripts/p2g-eval-merge.mjs`）

- `--recovery <授权文件>` 时：原中止记录被识别为**异常证据**，写入 `recovery.abortedEvidence`，**不参与样本计数**；
- 恢复结果必须绑定同一 `abortedRunId` 且授权指纹一致，否则拒绝；
- 恢复结果必须 `completed === requested`，否则拒绝；
- 输出 `recovery.consumedBy` 记录该授权被哪次运行消费，防止重复计分；
- 不带 `--recovery` 时，中止记录照旧导致 INCOMPLETE（不会被当成正式样本混入）。

## 4. 顺带修复：冻结指纹的换行归一化

发现 `plan-index.json` 在 Windows 检出为 CRLF 后，其字节 SHA-256 与冻结指纹不一致（`plan_index_sha256_mismatch`）。
现统一按 **LF 归一化**后计算 `plan-index` / 清单文件指纹（runer、merge、清单生成器三处一致），
避免同一提交在不同平台/检出方式下产生假阳性。**已提交的冻结指纹值本身不需要改动**。

## 5. 评测工具版本与应用版本分开记录

- 被测应用版本：由服务端 `LEMO_BUILD_HEAD` 与 `identity.serverDiagnosticsAtStart.build.head` 固定为 `c8119a9`；
- 评测工具版本：结果 JSON 新增 `toolHead`（运行评测脚本时所在工作树的 `git rev-parse HEAD`），
  与 `identity` 分开记录，不参与"实验身份一致"判定，但出现在报告里以便复现。

## 6. 测试（仅 fake / 离线）

`tests/lib/p2g-zero-call-recovery.test.ts`（15 例）覆盖：允许路径、原调用非 0、结算口径错误、未确认、
原记录有回答/自述完成/显示有调用、非中止、缺失、授权重复消费、授权scope/子批/授权人缺失、
`checkSubBatchReuse` 放行与拦截、账本只追加、汇总保留证据不重复计分、错误授权指纹拒绝、无 `--recovery` 时不得混入。

## 7. 恢复前的环境核验（2026-12-13，真实服务，无模型调用）

| 项 | Next 侧 | PocketBase 侧 | 结论 |
| --- | --- | --- | --- |
| 个人日额度 | 1000 | 1000 | 一致 |
| 全站日额度 | 1000 | 1000 | 一致 |
| 最大并发 | 2 | 2 | 一致 |
| 被测 HEAD | `c8119a9` | — | 未变 |
| 模型 / 回落 | `glm-4.7-flashx` / 空 | — | 未变 |
| 服务端 Provider 硬上限 | 24 | — | 本子批 24 |
| 知识模式 / 索引 | `off` / `null` | — | Off 不伪造索引 |

**测试账号当日额度**（`agent_usage_daily`，date=2026-12-13，未清除历史）：

| ownerId | requestCount |
| --- | --- |
| 普通合成账号 `pkdlandsr709gn2` | 20 |
| `_global` | 20 |

→ 个人剩余 980、全站剩余 980，远高于本子批 20 个请求。**未使用管理员无限额度、未清空用量记录。**

**与第一次实验的环境差异（如实记录，不声称条件完全相同）**：

1. PocketBase 侧额度由默认 20 改为 1000（第一次实验时 PB 仍为默认值，Next 为 1000）；
2. 全站额度同为 1000；
3. 服务进程在本轮重启过（`startedAt` 变化），被测代码与配置未变；
4. 评测工具版本前进到含恢复机制的提交（`toolHead` 单独记录），被测应用 HEAD 仍为 `c8119a9`。

## 8. 边界

该机制**不是**"失败自动重试"：必须由所有者逐次显式授权、绑定具体 `abortedRunId`、且原运行必须是零调用。
它不会改变题集、模型、提示词、检索参数与评分阈值，也不改变正式 A/B 的样本量。
