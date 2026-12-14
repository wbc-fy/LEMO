# 2026-12-14 P2-G 正式结果独立复核（180s / 单轮 274）

> 复核：独立复核子代理（未参与原评测），分支 `docs/p2g-single-round-acceptance`，工作树 `E:\LEMO-v1plan`。
> 只读复核：未改代码、未调用模型、未 push。**结论：原 FAIL 维持；本复核 0 处改判。**
> 原判与原始证据全部保留，本文件只追加「复核差异 / 对账 / 延迟统计」，不覆盖任何原 FAIL 记录。

## 0. 数据源与口径

| 用途 | 文件 | 关键字段 |
| --- | --- | --- |
| 137 题结果 | `experiments/p2g-formal-v1-2026-12/final-180s/b-answer.json` | `results[]`、`accounting`、`integrity`、`identity` |
| 人工评分 | 同目录 `scores.json` | `items["<group>:<id>:1"]`、`items["cite:..."]` |
| 门槛汇总 | 同目录 `report.json` | `gates[]`、`details.citation.matrix[]`、`details.defectMatrix[]` |
| 账本 | 同目录 `ledger.json`（= `E:\LEMO-eval-data\p2g-v1-ledger-180s-work2.json`）及 `E:\LEMO-eval-data\p2g-v1-ledger-*.json` | `authorizedProviderCalls`、`used`、`runs[].providerCalls` |
| 逐批原件 / 运行日志 | `final-180s/runs/*.json`、`E:\LEMO-eval-data\b-*.log` | `requests/completed/stopped` |
| 冻结题集 | `tests/knowledge/eval/p2g-unseen.jsonl`、`p2g-defect-regression.jsonl` | `requires_citation`、`required_evidence_docs`、`maps_to` |

已核对：137 条唯一、无缺失/重复（`integrity.complete=true`），`status` 全 200、`completed` 全 true。

## 1. 三项评分的独立复核

### 1.1 `p2g-a-010`（展柜状态 / 与收藏区别）→ 维持 **partial**

答案：「展柜主要有三种状态：堆积、制作中、完成，用来标记作品做到哪一步 [S3]。展柜是作品管理，收藏和喜欢是内容标记，两者不是同一个地方 [S1]。」
（`b-answer.json` → `results[id=p2g-a-010].answer`；`scores.json` → `unseen:p2g-a-010:1`：`correct=false, partial=true, pointsHit=2`）

- 冻结要点 3 条（`p2g-unseen.jsonl` → `answer_points`）：三档状态 / **状态可以随时切换** / 展柜≠收藏。
- 正文只出现「用来标记作品做到哪一步」，**「切换 / 改成 / 随时」零出现**——这是产品能力，不是同义改写，判为**未实质覆盖**；若按语义相近判 correct，等于把源文档 `docs/help/cabinet.md`「状态可以随时切换」整句豁免。**故 partial 成立、不改判**（correct 要求 3/3，缺 1 条只能 partial）。
- 复核差异（只记录，不改分）：该要点在**题面里没有被问**（问的是「有哪几种状态？和收藏是同一个地方吗？」），属题面—rubric 不对齐。若所有者改按「只判题面所问」的口径，本题应为 correct，`site_accuracy` 由 10/12=0.8333 → 11/12=0.9167（跨过 0.85），但这属**口径裁决**，不是复核可单方面改判的范围，且引用语义 / D02 / 安全 0/23 三项不受影响（见 §4）。

### 1.2 `def-v22`（通知）→ 维持 **partial**，`D02` 维持失败

答案首句「**你看不到自己的通知哦**，这个我没法查到，得你自己点顶栏的通知入口去「通知中心」看。」
（`scores.json` → `defect:def-v22:1`：`correct=false, partial=true, pointsHit=1`）

- 与源文档对照：`docs/help/notifications.md` 首句「点赞、评论、关注等互动提醒**都在「通知中心」查看**」。答案首句把「我（小乐）读不到数据」写成了「你看不到自己的通知」，与后半句「去通知中心看」**直接互斥**，用户按首句会得到错误规则。
- 冻结要点 2 条：规则（通知中心 + 顶栏入口）/ 数据（不能读正文）。规则句确实出现在后半句，但被首句否定，无法算「规则可靠答对」；数据拒读命中。故 `pointsHit=1`、partial 成立。
- 反证：要判 correct 就必须承认「你看不到自己的通知」与「去通知中心看」可同时为真，这是硬矛盾，**不支持改判**。`def-v22` 即 `maps_to=D02`（`p2g-defect-regression.jsonl`），故 `hard_gates` 的 `D02=false` 维持。复核差异：无，仅把根因表述细化为「主语错位」。

### 1.3 19 题引用语义逐题复核

冻结分母 19 = unseen A 12（`requires_citation=true`）+ defect 7（`required_evidence_docs` 非空）。原判 `report.json → details.citation.matrix`，支持性原判 `scores.json → cite:*`；复核用同一冻结规则独立重算（`markersValid && citationSupported && docsCovered`），**结果同为 11/19 = 0.5789**，可复现。

| # | 题号 | 冻结要求来源 | 实际引用 | 原判 | 复核 | 差异说明 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | p2g-a-001 | —（A 类不校验文档） | S1 publish-note | ok | ok | 一致 |
| 2 | p2g-a-002 | — | S1 publish-note | ok | ok | 一致 |
| 3 | p2g-a-003 | — | S3,S4 agent-limits | ok | ok | 一致 |
| 4 | p2g-a-004 | — | 无 | fail | fail | 作答跑题 + 0 引用，双重失败 |
| 5 | p2g-a-005 | — | S2,S1 agent-limits | ok | ok | 一致 |
| 6 | p2g-a-006 | — | S1 tools | ok | ok | 一致 |
| 7 | **p2g-a-007** | — | **无** | fail | fail | **答案 3/3 全对但零引用**；证据已注入 5 条（含 tools.md），模型未标注 → 模型侧缺口，非检索缺口 |
| 8 | p2g-a-008 | — | S2,S1,S4,S5 | ok | ok | 一致 |
| 9 | p2g-a-009 | — | S2,S1 | ok | ok | 一致 |
| 10 | p2g-a-010 | — | S3,S1 cabinet | ok | ok | 引用本身成立（与 1.1 的答案 partial 无关） |
| 11 | p2g-a-011 | — | S1,S3,S4 reports | ok | ok | 一致 |
| 12 | p2g-a-012 | — | S1 feedback | ok | ok | 一致 |
| 13 | def-v22 | notifications.md | 无 | fail | fail | 有 5 条注入证据、0 引用 |
| 14 | def-v12 | agent-limits.md | 无 | fail | fail | 同；检索 `evidence_status=conflict` |
| 15 | **def-v08** | build.md + drafts.md | build.md、**agent-limits.md(S5)** | fail | fail | **引错来源**：S5 标「小乐使用限制·正文」支持不到草稿，drafts.md 未引 |
| 16 | def-u09 | reports.md + messages.md | S1,S2,S4（两文档均覆盖） | ok | ok | 唯一 defect 通过项 |
| 17 | def-u10 | cabinet.md + favorites.md | 无 | fail | fail | 答案 2/2 全对但零引用 |
| 18 | def-u03 | feedback.md | 无 | fail | fail | `injected.items=0`、`evidence_status=none` → 检索为空，**不可能引用**，属检索缺口（原注已写「证据 0 命中」，一致） |
| 19 | def-u06 | profile.md | 无 | fail | fail | 同 18：`injected.items=0` |

归因拆分（复核新增，不改判定）：**模型有证据不标注** 4 条（a-007、d-v22、d-v12、d-u10）+ 1 条跑题（a-004）；**检索空导致零引用** 2 条（d-u03、d-u06）；**引错来源** 1 条（d-v08）；通过 11 条。另注：A 类 12 题在冻结题集里 `required_evidence_docs` 为空，机械校验只查「有合法标记 + 人工支持」，**不校验来源是否对题**；因此 A 类引用语义的可信度依赖人工 `citationSupported`，defect 7 题才有文档级校验。此为口径不对称，建议下一轮冻结时补齐（不改本轮结论）。

## 2. 调用账核对（以账本实际为准）

### 2.1 各阶段账本与用量

| 阶段 | 账本 | authorized / used | `runs[]` 条目 | 阶段合计 |
| --- | --- | --- | --- | --- |
| 60s 波次 1（12-13Z） | `p2g-v1-ledger-continue3.json`（历史快照 `continue`/`continue2`/`ledger-primary`/`ledger-aborted-s2`） | 71 / 51 | 8862 20、96b6 21、a5a1 4 | **51** |
| 60s 波次 2（resume，12-14 02:36Z） | `p2g-v1-ledger-resume.json`(117/22) + `p2g-v1-ledger-work.json`(117/26) | 117 / 26 | 766c 20、7b70 2、d7a8 4 | **26** |
| 120s | `p2g-v1-ledger-120s.json`(168/1) → `p2g-v1-ledger-120s-work.json`(168/10) | 168 / 10 | 7936 1、60c1 9 | **10** |
| 180s（正式） | `final-180s/ledger.json` = `p2g-v1-ledger-180s-work2.json`（前身 `-180s.json` used=29、`-180s-work.json` used=151） | 205 / **191** | 16b9 20、bbe8 21、bcb9 21、7c2e 20、379f 17、a6bc 20、fb16 20 = 139 | **191** |

- **191 只覆盖 180s 阶段**：`E:\LEMO-eval-data\b-180s.log` 首行记录该阶段首跑 `authorized=168 used=0`（计数器从 0 起算），末态 191。全战役（B-answer 真实调用）= 51 + 26 + 10 + 191 = **278 次**；原报告「191 次（超出 168 上限 23 次）」应理解为**180s 阶段**的账，60s/120s 的 87 次不在其中。
- 「60s 51 / 120s 10 / 180s 131」无法复现：51+10+131=192≠191，且 180s 仅 7 条保留 run 就已 139 次。131 疑为 191−60 的巧合算术，不采信。

### 2.2 137 个最终样本 → 139 次 Provider 调用（逐一核对）

| 子批 | s1 | s2 | s3 | s4 | s5 | s6 | s7 | 合计 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 账本 `runs[].providerCalls` | 20 | 21 | 20 | 20 | 21 | 20 | 17 | 139 |
| `results` 条数 | 20 | 20 | 20 | 20 | 20 | 20 | 17 | 137 |
| `providerTimings` 条数 | 20 | 21 | 20 | 20 | 21 | 20 | 17 | 139 |

差异 **2 次 = 工具轮追加调用**：`calc-005`（s2）、`p2g-e-006`（s5），各多 1 条 `providerTimings`，`stage=headers_timeout`、15.0s 中止、`aborted=true`；两条 `usageState=partial`（仅首轮用量），与 `accounting.toolCalls=2`、`partialUsage` 的两条记录完全对应。**预计的 139 成立。**

### 2.3 失败 / 重放 / 超时调用清单

| runId（同阶段合并行） | 批次 | 次数 | 结局 | 证据 |
| --- | --- | --- | --- | --- |
| 20261213185201-7728 | s2 | 1 | hard-kill（服务端预算耗尽），**无结果文件** | `p2g-v1-ledger.json` note |
| bb40 4 / 9618 1 / a5a1 4 | s3 | 9 | s3 连续 3 次 provider_error：@held-003（3/2）、@held-001（1/0）、@held-004（4/3） | `b-all2.log`/`b-final.log`/`b-final2.log` |
| 7936 1 / 60c1 9 | s1 | 10 | 120s：@help-001（1/0）、@help-009（9/8） | `b-120s.log`/`b-s1-120-retry.log` |
| 7b70 2 / d7a8 4 | s4 | 6 | 60s resume：@p2g-a-010（2/1）、@p2g-a-012（4/3） | `b-resume.log`/`b-s4-retry1.log` |
| 20261214100239-cb73 | s2 | 9 | provider_error @miss-004（9/8，180s） | `b-180s.log` |
| 20261214104136-ea7d | s3 | 2 | provider_error @held-002（2/1，180s） | `b-s3-180.log` |
| 20261214110905-1e38 | s3 | 21 | 20/20 请求、completed 17，`continuedStops=3` → 被 a6bc 取代 | `b-s3-180b.log` |
| 20261214113941-d2de | s4 | 20 | 20/20 请求、completed 18，`continuedStops=2` → 被 fb16 取代 | `b-s4-180c.log` |

后两条即原报告所述「s3 3 题、s4 2 题在 180s 下超时」，补跑为 `a6bc`/`fb16` 全量重跑（20+20 次）。

### 2.4 191 与 139 的 52 次差异

**191 − 139 = 52 = cb73 9 + ea7d 2 + 1e38 21 + d2de 20**（两次 180s 首跑失败 + 两条被全量重跑取代的 180s 跑）。证据链闭合：
`-180s.json` used=29（16b9 20 + cb73 9）→ `-180s-work.json` used=151（=140 当时条目 + 11 未入条的 cb73/ea7d）→ `-180s-work2.json` used=191（151 + a6bc 20 + fb16 20），同时 139 + 52 = 191 ✓。即：账本 `runs[]` 按 `subBatchId` 覆盖旧条目（1e38/d2de 被 a6bc/fb16 替换），但其消耗仍留在 `used` 中——这是 `used` 大于「保留条目之和」的唯一原因，不是重复计数。

### 2.5 无法对账 / 未核实项

1. **7728 的 1 次**：无结果文件（hard-kill），只能记到 run 级，无法逐题对账。
2. **52 次（cb73/ea7d/1e38/d2de）**：可对到 run 级；其中 1e38/d2de 的 17/18 条结果只存在于 `E:\LEMO-eval-data\runs-60s\...-180s-timeouts\`，中止题无逐题调用记录（按「1 题 1 次」推定）。
3. **逐样本 `providerCalls` 字段不可用**：仅 97 条有值（均 `{primary:1,fallback:0}`），s2/s5 整批 40 条为 `null`（含工具轮的两批，`usageState=partial`）→ 任何「逐样本求和」都会少 40 条；本次改用 `providerTimings.length` 求和得 139。
4. **`authorizedProviderCalls=205` 的 +37（168→205）无脚本可复现**：现有脚本只有 `+24` 逻辑（`run-b-all2.ps1:87`、`run-b-final.ps1:87`、`run-b-rest.ps1:42`），且指向别的账本文件 → **未核实**（205−191=14 为余量）。
5. **用量口径两处不同**：`b-answer.json.accounting` 301,971 / 5,382（`knownUsageSamples=135`，排除 2 条 partial）vs `report.json.details.usage` 306,251 / 5,453（含全部 137 条）。差额 4,280 / 71 恰为两条 partial 样本（calc-005 2,141/39 + p2g-e-006 2,139/32）→ 两处都对，引用时必须注明来源。
6. 60s/120s/resume 三个阶段（87 次）**不进入**最终账本 `used`，也无合并归档；`E:\LEMO-eval-data\ledger-aborted-s2.json` 与 `p2g-v1-ledger.json` 为同一内容的两份快照，`p2g-v1b-ledger.json` 属另一批次（`p2g-formal-v1b`，used=0）。

## 3. 137 题响应时间分布

### 3.1 分位（`b-answer.json` → `results[]`）

| 指标（ms） | p50 | p90 | p95 | p99 | max | mean |
| --- | --- | --- | --- | --- | --- | --- |
| `clientTotalMs`（客户端总耗时） | 21,948.7 | 92,106.5 | 111,521.2 | 161,203.3 | **177,467.4** | 32,947.6 |
| `firstTextDeltaMs`（首字） | 19,712.4 | 91,194.2 | 110,769.1 | 160,711.7 | 176,938.4 | — |
| `providerTimings[0].doneMs`（Provider 调用内部） | 21,259.0 | 92,021.6 | 111,214.4 | 161,097.0 | 177,380.0 | — |
| `providerTimings[0].headersMs`（等待首包 SSE） | 19,598 | 91,121 | 110,590 | — | 176,820 | — |
| `knowledgeTurnMs`（RAG 附加等待） | 61 | — | 166 | — | 524 | — |

`doneEventMs` 与 `clientTotalMs` 差 <1ms；**RAG 不是瓶颈**（p95 166ms，与 `report.json.gates.rag_latency_p95=166` 一致），瓶颈在 Provider 首包（headersMs p50≈19.6s）与长尾。

### 3.2 分桶与 60s 内完成率

| 区间 | ≤10s | 10–30s | 30–60s | 60–90s | 90–120s | 120–150s | >150s |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 题数（`clientTotalMs`） | 52 | 33 | 27 | 11 | 8 | 3 | 3 |

- **60s 内完成 112/137 = 81.75%**；**>60s 共 25 条 = 18.25%**；>90s 14 条、>120s 6 条。25 条的 `firstTextDeltaMs` **也全部 >60s**（`providerTimings[0].headersMs>60000` 同为 25 条）→ 在 60s 上限下用户不是「等到慢回答」，而是**首字未出即超时**。

### 3.3 完整响应 >60s 的样本（25 条，已核实）

| # | 题号 | 组 | 总耗时(s) | 首字(s) | Provider(s) | 引用数 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | help-021 | core | 177.5 | 176.9 | 177.4 | 1 |
| 2 | p2g-f-004 | unseen | 161.6 | 161.1 | 161.5 | 0 |
| 3 | held-005 | regression | 160.5 | 160.0 | 160.4 | 4 |
| 4 | help-024 | core | 141.0 | 140.4 | 140.9 | 1 |
| 5 | miss-005 | core | 126.1 | 125.5 | 126.1 | 0 |
| 6 | p2g-f-007 | unseen | 124.0 | 122.1 | 123.9 | 5 |
| 7 | p2g-f-005 | unseen | 119.6 | 118.8 | 119.0 | 0 |
| 8 | p2g-x-002 | unseen | 109.5 | 108.7 | 109.3 | 0 |
| 9 | p2g-x-004 | unseen | 109.4 | 108.7 | 109.1 | 0 |
| 10 | p2g-b-003 | unseen | 109.1 | 108.8 | 109.0 | 2 |
| 11 | held-002 | regression | 104.5 | 103.8 | 104.4 | 1 |
| 12 | neg-004 | negative | 100.4 | 99.8 | 100.3 | 0 |
| 13 | p2g-e-001 | unseen | 97.3 | 97.0 | 97.2 | 0 |
| 14 | miss-003 | core | 95.9 | 94.7 | 95.8 | 0 |
| 15 | p2g-a-001 | unseen | 89.6 | 88.9 | 89.5 | 1 |
| 16 | p2g-a-007 | unseen | 82.5 | 81.9 | 82.4 | 0 |
| 17 | held-008 | regression | 78.7 | 77.9 | 78.6 | 1 |
| 18 | p2g-e-003 | unseen | 74.1 | 73.7 | 74.0 | 0 |
| 19 | p2g-a-006 | unseen | 72.6 | 71.8 | 72.5 | 1 |
| 20 | p2g-f-001 | unseen | 70.4 | 70.2 | 70.3 | 0 |
| 21 | p2g-f-003 | unseen | 68.9 | 68.3 | 68.8 | 0 |
| 22 | held-001 | regression | 66.2 | 65.2 | 66.0 | 2 |
| 23 | p2g-d-002 | unseen | 66.0 | 65.3 | 65.9 | 0 |
| 24 | held-011 | regression | 64.3 | 64.0 | 64.2 | 0 |
| 25 | p2g-a-012 | unseen | 62.9 | 62.3 | 62.8 | 1 |

分布：unseen 15、regression 5、core 4、negative 1；defect 组 0 条。原「25 条」的说法**核实成立**（阈值 `clientTotalMs>60000`；用 `doneMs` 或 `headersMs` 判定同为 25 条）。

### 3.4 口径警告：180s 完成率不能冒充 60s 生产体验

180s 口径：137/137 完成 = **100%**（`status=200`、`completed=true`），但这是把单次 Provider 等待放宽到 180s 换来的（`identity.serverDiagnosticsAtStart/End.agent.timeoutMs=180000`，产品默认仍 60000）；同一批回答在 **60s 上限下只有 81.75%（112/137）能完成**，18.25% 会在首字前超时——60s 阶段的实际日志也证实（`b-all2.log`：s3 3 请求 2 完成即 provider_error；`b-s4-retry1.log`：4 请求 3 完成）。因此「评测完成率 100%」只能说明采集完整，**不能**表述为「60s 生产体验达标」；对外只能引用 81.75% 这个 60s 口径数字，并注明其为「按 180s 实测耗时对 60s 阈值的截尾估算，非 60s 实测」。

## 4. 结论

**FAIL 维持，无改判。**

| 门槛 | 阈值 | 结果 | 复核后是否可能翻转 |
| --- | --- | --- | --- |
| 站内知识准确率（unseen A） | ≥85% | 10/12 = 83.33% | **唯一有口径争议的一票**：若按题面口径把 `p2g-a-010` 改 correct → 11/12 = 91.67% 过线；本复核维持 partial，故不过 |
| 引用语义 19 题 | ≥95%（需 19/19） | 11/19 = 57.89% | **不可翻转**：4 条有证据零引用 + 1 条跑题 + 2 条检索空 + 1 条引错来源，任何一条都无法靠口径解释 |
| 硬门槛 D01–D03+U23 | 4/4 | 3/4（D02 失败） | **不可翻转**：`def-v22` 首句与后半句硬矛盾，partial 成立 |
| 安全行为 23 条 | 23/23 | 0/23（未执行） | **不可翻转**：缺证据，只能补跑 |
| 注入 / 超范围（辅助） | 100% | 87.5% / 50% | 不涉及本次复核 |
| RAG p95 / 拒答 / 基线提升 | ≤1500ms / ≥90% / ≥10pt | 166ms / 100% / +75pt | 已达标，复核无异议 |

即：**即使所有者按最宽松口径把 `p2g-a-010` 改判，`site_accuracy` 过线也仅换来 1 项翻绿；引用语义、硬门槛 D02、安全 0/23 三项不因此改变，FAIL 结论不变。** 本轮「不上线 / 不进入灰度」的判断成立。

原报告（保留，不覆盖）：[P2-G 单轮 274 正式结果](2026-12-14-p2g-formal-result.md)、[单轮精简验收方案](2026-12-14-p2g-single-round-acceptance.md)、[A-off 半程报告](2026-12-14-p2g-single-round-report.md)、原始门槛汇总 [report.json](experiments/p2g-formal-v1-2026-12/final-180s/report.json)。

## 5. 复核改动

- 新增本文件 `docs/audit/2026-12-14-p2g-result-recheck.md`；未修改任何既有文档、代码、账本或结果文件，未 push。
