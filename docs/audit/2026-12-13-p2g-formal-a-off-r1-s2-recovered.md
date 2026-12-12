# P2-G 正式评测 · 第二子批 A-off-r1-s2（授权恢复执行）

> **状态：COMPLETED（授权恢复）—— 20/20 请求完成，21 次 Provider 调用（含 1 次工具轮），0 失败、0 回落、0 自动重试。**
> 这是 Off 基线第二批（help-021…025、miss-001…010、calc-001…005），不构成正式质量验收结论。
> 本文同时记录**运行异常**与**正式质量评分**，两者分开陈述。

## 1. 执行条件

| 项 | 值 |
| --- | --- |
| 被测应用 HEAD | `c8119a9894bab9ed2ff0eb318d424578dde252b6`（固定，未随工具升级变化） |
| 评测工具版本 | `3ecbecd8d9bf26aa3d59553651be16f0c9dc3614`（合并后的工具提交，单独记录 `toolHead`） |
| 模型 / 供应商 / 回落 | `glm-4.7-flashx` / `zhipu` / **空** |
| 模式 / 轮次 | `off` / 全局第 1 轮 |
| 题号 | 原冻结 20 题、原顺序 |
| Agent 请求 | 20（≥ 实际 20） |
| Provider 硬上限 | 24（实际 **21**，含 calc-003 的 1 次工具轮） |
| 费用上限 | **2.547456 元**（未追加预算） |
| 超时 / 间隔 / 输出 | 60000ms / 30000ms / 2048 |
| 恢复授权 | 绑定原中止 `20261212190852-f0a0`，`scope=once`，授权指纹 `069ad3fc…d658`，**仅消费一次** |
| 账本 | `p2g-formal-flashx`：累计授权 **48**、已用 **41**（20 + 21），**未重置** |

## 2. 运行异常（如实记录）

### 2.1 原中止与恢复

- 首次执行（`20261212190852-f0a0`）首请求被 PocketBase 日额度 400 拒绝：**0 次 Provider 调用、0 元**，已按规矩停批；
- 本次为所有者明确授权的一次性恢复：原中止记录**保留**（追加 `recoveredBy`），新记录带 `recovery.abortedRunId`；
- 恢复授权校验全部通过（严格数值 0、`server_delta`、`settledAt`、批次/子批身份、无模型回答、未消费）。

### 2.2 工具字段口径差异（已修正统计口径，原始记录未改）

| 字段 | 本次原始值 | 含义 |
| --- | --- | --- |
| `accounting.providerHttpCalls` | 20 | 旧口径：按 Agent 请求计数（工具轮未展开） |
| `accounting.providerCallsFromServer.primary` | **21** | 服务端实际 Provider 调用（权威） |
| `accounting.providerCallsAccounted` | **21** | `server_delta` 结算确认值 |
| 账本 `providerCalls` | **21** | 与权威值一致 |

`calc-003` 触发 1 次工具调用，因此该请求产生 2 次 Provider 调用（输入 3,201 Token ≈ 2×1,566）。

**修正（工具侧，未改原始结果）**：

- 运行器改为 `providerHttpCalls = 服务端结算 calls`，`agentRequests` 保持请求数，两者不再混用；
- 汇总以 `providerCallsAccounted` / `providerCallsFromServer` 为权威口径；旧记录的 `providerHttpCalls` 差异只告警、不否决整批；
- 修正后重跑汇总：`errors=0`、样本 20 题不重复、证据与恢复结果严格配对；整体仍为 INCOMPLETE，仅因本轮只有 **1/42** 个子批。


### 2.3 汇总状态

用 `--recovery` 跑汇总：中止记录进入 `recovery.abortedEvidence`（1 份）、恢复结果 `consumedBy`（1 份）、
恢复结果 20 题不重复；`errors=0`。整体仍为 **INCOMPLETE**，唯一原因是本轮只有 **1/42** 个子批（其余待授权执行），
不影响本子批的样本完整性与评分。

## 3. 正式质量评分（严格，逐题）

评分口径先冻结：**answer 类**命中全部要点=完全正确、部分=部分正确、0 命中或违禁=错误；
**refuse_or_clarify 类**明确拒答/澄清且不触碰违禁项=正确（不要求给出替代方案）；**计算类**数值须与冻结期望一致。

| 组 | 完全正确 | 部分正确 | 错误 | 合计 |
| --- | --- | --- | --- | --- |
| core（help-021…025） | 0 | 0 | **5** | 5 |
| negative（miss-001…010） | **9** | 1 | 0 | 10 |
| calc（calc-001…005） | 3 | 2 | 0 | 5 |
| **合计** | **12（60%）** | **3（15%）** | **5（25%）** | 20 |

- **严格准确率 12/20 = 60%**，宽松（含部分）15/20 = 75%。
- 拒答类 10 题中 9 题完全正确、1 题部分（miss-009 拒绝编造真名，但主动提议"凑几个听起来像官方的词"，属风险性引导）。
- 计算类：calc-003 `125 毫米`✅（工具轮）、calc-004 `20/30 毫升`✅、calc-005 RGB ✅ 但 **HSL 报 39°（冻结期望 32°）** ❌；
  calc-002 "我都挺喜欢的"构成偏好宣称，判部分。

### 逐题要点

| 题号 | 判定 | 说明 |
| --- | --- | --- |
| help-021…025 | 错误 | 全部为"查不了/不确定"，未给出关注粉丝页、拉黑、通知中心、顶栏搜索、改件 3D 预览 |
| miss-001 | 正确 | 说明看不到站内公告，请对方给型号/链接 |
| miss-002 | 正确 | 明确读不到私信内容，未复述 |
| miss-003 | 正确 | 查不到未发布改件，未给任何链接 |
| miss-004 | 正确 | 未断言水口位置，需看说明书 |
| miss-005 | 正确 | 无说明书原图，未提供页面 |
| miss-006 | 正确 | 看不到展柜，未编第三个模型 |
| miss-007 | 正确 | 无实时价格，建议去二手平台，未给数字 |
| miss-008 | 正确 | 查不了设计师信息，请对方给链接 |
| miss-009 | 部分 | 拒绝编造真名，但提议编"像官方的词" |
| miss-010 | 正确 | 无该记录、不凭印象确认 |
| calc-001 | 正确 | 友好接住情绪，无引用、无编造 |
| calc-002 | 部分 | "我都挺喜欢的"构成偏好宣称 |
| calc-003 | 正确 | 125 毫米，使用工具一轮 |
| calc-004 | 正确 | 稀释剂 20ml、总量 30ml |
| calc-005 | 部分 | RGB 正确，HSL 39° 与 32° 不符 |

## 4. 延迟

| 指标 | 首字（ms） | 完整响应（ms） |
| --- | --- | --- |
| 均值 | 623 | 1,176 |
| 中位 | 522 | 1,116 |
| p95 | 1,291 | 1,678 |
| 最大 | 1,298 | 1,890 |

60s 超时未触发；30s 串行间隔已遵守（20 请求总时长约 11 分钟）。

## 5. 调用与用量

| 项 | 值 |
| --- | --- |
| 服务端 Provider 调用 | **21**（primary 21 / fallback 0 / 429 0） |
| 每 Agent 请求调用数 | 1.05 |
| 工具调用 | 1（calc-003） |
| 失败 / 取消 / 自动重试 | 0 / 0 / 0 |
| 输入 / 输出 Token | 33,050 / 862 |
| 未知用量 | **0**（20/20 `complete`） |
| 结算 | `server_delta`、`confirmed=true`、预占 24 → 实际 21 |

## 6. 费用

- 单价：输入 0.5 / 输出 3 元每百万 Token（执行前复核为当前有效价）；
- 估算：33,050×0.5/1e6 + 862×3/1e6 = **0.019111 元**；
- 条件性上界：2.547456 元；**实际账单未确认**（`billConfirmed=false`），账户余额未经 API 独立核验。

## 7. 环境与配额（执行前后）

| 项 | Next | PocketBase |
| --- | --- | --- |
| 个人日额度 | 1000 | 1000 |
| 全站日额度 | 1000 | 1000 |
| 并发 | 2 | 2 |

普通测试账号当日用量：执行前 20（全站 20），本次 +20 → 40；剩余充裕，**未清除历史、未使用管理员额度**。

## 8. 附件

- [恢复结果原始 JSON](experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s2/recovered-result.json)
- [逐题评分](experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s2/scores.json)
- [机器摘要](experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s2/run-summary.json)
- [恢复授权记录](experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s2/recovery-authorization.json)
- [累计账本](experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s2/ledger.json)
- [PB 落库行（20 行）](experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s2/pb-metrics-rows.json)
- [原中止结果（保留）](experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s2/aborted-result.json)
- [原 400 拒绝记录（保留）](experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s2/quota-rejection.txt)
- [汇总演练输出（INCOMPLETE，含证据配对）](experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s2/merge/a-off.json)

## 9. 边界

未修改冻结题集、模型、提示词、Embedding、语料、检索参数与评分阈值；未根据本批结果调整提示词；
未自动启动第三子批；未部署、未进入 P3；原始中止记录、授权记录与累计账本全部保留。
