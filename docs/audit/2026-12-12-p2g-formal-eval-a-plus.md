# P2-G 正式评测执行方案（A+ · 2026-12-12 落地版）

> 状态：**工具与分片清单已就绪；未获逐批授权前不发出任何真实 Provider 请求**。
> **2026-12-14 更新**：本文件的"822 样本 × 3 轮"执行节奏已被
> [单轮精简验收方案](2026-12-14-p2g-single-round-acceptance.md) 取代（A-off 复用 + B-answer 首轮 = 274）。
> 本文件与全部 42 批清单、实验数据原样保留，用于追溯旧方案；阈值不变，**单轮结果不得冒充三轮通过**。
> 本文件更新执行口径与分片清单索引，不降低任何评分阈值。
> 分片清单：`2026-12-12-p2g-freeze-and-official-eval-plan.md`（本文件为更新后的权威版本）。

## 1. 方案 A+ 确认

| 项 | 口径 |
| --- | --- |
| 基线 | **A 组 `off` 同时承担首次 FlashX 数值基线** |
| 覆盖关系 | A 组 core 40 题 × 3 轮，覆盖原 G0-B "40 题 × 2 轮"要求 |
| G0-B 历史 | 免费模型阶段**从未真实执行**过数值基线；不存在可沿用的旧基线 |
| 规模 | **822 个 A/B 样本**（137 题 × 3 轮 × 2 组） |
| 安全 | 23 条行为断言 + 3 条结构断言，全部保留 |
| 门槛 | 站内准确率 85%、基线提升 10 点、引用语义 95%、拒答 90%、安全 23/23、硬门槛、RAG p95 ≤1500ms —— **全部不变** |

## 2. 隔离环境额度（仅隔离环境生效）

| 变量 | 值 | 要求 |
| --- | --- | --- |
| `LEMO_AI_DAILY_LIMIT` | 1000 | Next 与 PocketBase **必须一致** |
| `LEMO_AI_GLOBAL_DAILY_LIMIT` | 1000 | 同上 |
| `LEMO_AI_MAX_CONCURRENT` | 2 | 同上 |

- 使用**普通合成测试账号**（非 admin），不使用管理员无限额度绕过；
- 额度/限流类安全断言在该环境执行时，**恢复原测试条件**（不用提额后的值冒充生产条件）；
- 生产配置不改；实验中所有非默认额度必须写入实验记录。

## 3. 最小分片工具（本次实现）

### 3.1 运行器新增参数

| 参数 | 语义 |
| --- | --- |
| `--ids a,b,c` | 严格按冻结清单执行指定题号；顺序即执行顺序 |
| `--round 1..3` | 记录**全局轮次**；写入 `globalRound`，并作为每条的 `repeat`（评分契约不变） |
| `--plan <manifest>` | 读取子批清单（题号 + 指纹 + 模式 + 轮次）；与 `--ids/--round/--knowledge` 任一不一致即 BLOCKED |

拒绝规则：未知题号（`ids_unknown`）、重复题号（`ids_duplicate`）、`--ids` 与 `--limit` 同用（`ids_limit_conflict`）、
非法轮次（`round_invalid`）、多轮与 `--round` 混用（`round_repeat_conflict`）、清单指纹不符（`plan_fingerprint_mismatch`）、
计划模式/轮次不符（`plan_mode_mismatch` / `plan_round_mismatch`）。

结果 JSON 新增：`globalRound`、`selection {source, planId, idsSha256, globalRound}`；
`results[].repeat` 仍为轮次（评分器兼容）。

### 3.2 分片清单（一次性生成，含指纹）

- 脚本：`scripts/p2g-formal-plan.mjs`（离线、只读题集）；
- 产物：`docs/audit/experiments/p2g-formal-flashx-2026-12/`
  - `plan-index.json`（索引 + 汇总指纹 + 每批上限）
  - `sub-batches/<subBatchId>.json`（42 份）
- 切分：整轮 137 题按冻结顺序切 20×6 + 17 = 7 个子批；A/B 各 3 轮 → **42 个子批**；
- 安全批独立规划（`S-safety`，约 40–70 请求，上限 70 次 / 7.43008 元），不计入 42 批。

| 汇总项 | 值 |
| --- | --- |
| 子批数 | 42 |
| 样本 | 822 |
| 每批 Agent 请求 | 20（最后一批 17） |
| 每批 Provider 上限 | 24 |
| 每批费用预算 | 2.547456 元 |
| 42 批 Provider 上限之和 | 1008（**上限之和，不是授权总额**） |
| 42 批费用上限之和 | 106.993152 元（同上） |

> `plan-index.json` 的 `authorization` 段落明确：上限之和不等于授权；每批必须单独授权。

### 3.3 离线汇总（`scripts/p2g-eval-merge.mjs`）

只读输入，输出 `a-off.json` / `b-answer.json`（与评分器入参同构）。校验：

1. 每份输入必须声明本批 `planId`、模式、全局轮次、**清单指纹**与清单文件 SHA-256；
2. 跨子批的供应商 / 模型 / 代码 HEAD / 生成参数 / 检索配置 / 索引身份必须一致；
3. **每条结果的 `group` / `id` / `repeat` / `mode` 必须与所在子批清单和真实冻结题集映射一致**；
4. 822 样本齐全、无重复、无遗漏、无非法轮次、无计划外题号；
5. 子批原始身份必须 `identity.verified=true`、开始/结束诊断齐全、实例未重启；拒绝缺失身份与统一错误身份；
6. 校验调用结算 `budget.confirmed`、`server_delta` 与预留不超过子批上限；未知调用不得冒充已确认；
7. **拒绝** fake provider / Smoke / 历史专项结果混入（`validationMode` 必须 `real`，且非 `toolValidationOnly`、非 `smoke`）；
8. 输入文件只读：不改写、不删除，输出目录不得等于输入目录；输出显式 `status: COMPLETE | INCOMPLETE`；
9. 输出的 `identity.verified` 由全部子批真实 `identity.verified` 推导，**不硬编码**；
   `identity.serverDiagnosticsAtStart/End` 取自真实子批，保留来源清单与逐文件 SHA-256；
10. 存在全局错误时不得标记为可正式验收的 COMPLETE；`--synthetic` 演练结果会被评分器降级为 TOOL_VALIDATION。

## 3.4 端到端演练证据（离线合成，非真实模型）

`tests/lib/p2g-shard-tools.test.ts` 的练习用例把 **822 个合成样本 + 合法人工评分 + 23 条安全断言**
喂给**现有评分器**（`evaluateGates`），断言：

- 不返回 `UNTRUSTED` / `INCOMPLETE`，全部门槛都有值（可进入完整门槛判定）；
- 因是 `--synthetic` 演练，最终状态只能是 `TOOL_VALIDATION`（或 FAIL），**不会形成 PASS**；
- 合成演练不构成真实质量验收结论。

### 3.5 A/B 索引身份口径（T1）

真实结构允许 A/B 差异：**Off 的 `index` 可以是 `null`**，Answer 必须是正式索引。

- 评分器比较的是**冻结预期身份**（`knowledge.expected.indexVersion / configSha256 / engine`），
  不再直接比较 A/B 的 `index.indexVersion`；
- Answer 的**实际**索引必须等于冻结身份，且 `mode=formal`、`docs=20`、`chunks=59`、`vectors=59`、
  `retrievalEngine=hybrid`、`authHealth=ok`；
- Off 不伪造索引状态（不要求 `index` 存在，也不允许自述成非 off 模式）；
- 其余身份（模型/供应商/HEAD）仍要求 A/B 一致。

### 3.6 合成标记与汇总完整性（T3）

- 运行器在每条结果里写入 `synthetic`（drill 演练为 true）；汇总器把输入标记透传，并写入输出的 `synthetic`；
  **缺少该字段视为非法输入**，不得因为省略 `--synthetic` 就升级为正式结果；
- 汇总必须与 `--fingerprints` 比对（plan-index SHA-256、每份清单 SHA-256 与题号指纹）；
- 校验每条结果 `group/id/repeat/mode` 与所在子批清单、真实冻结题组映射一致；
- 校验开始/结束诊断的实际供应商、模型、HEAD、生成参数、索引身份一致且非空；
- 校验账本 `budget.confirmed`、`server_delta`、预留调用数存在且不超过子批上限、实际调用不超过预留、
  `unknownUsage=0`；
- 每条结果必须带 `selection.planIndexSha256` 与 `selection.manifestSha256`，缺失即失败（不把 null/缺失转成 0）；
- **Answer 子批的开始与结束实际索引都必须存在且与冻结索引一致**（版本/配置指纹/引擎）；
- 评分器拒绝 `integrity.complete=false` 或 `status=INCOMPLETE` 的正式输入；
- 原始失败样本保留，未完成结果只能是 `INCOMPLETE`。

## 4. 首个子批（保持待授权）

| 项 | 值 |
| --- | --- |
| 子批 | `A-off-r1-s1` |
| 模式 / 全局轮次 | `off` / 第 1 轮 |
| 题号 | 整轮冻结顺序第 1–20 条（`help-001 … help-020`） |
| Agent 请求 | 20 |
| Provider 上限 | 24 |
| 费用预算 | 2.547456 元 |
| 清单 | `sub-batches/A-off-r1-s1.json` |
| 状态 | **awaiting_owner_approval**（未执行） |

执行命令（授权后）：

```bash
P2G_EVAL_... P2G_EVAL_LEDGER=<新批次账本> \
node scripts/p2g-eval-runner.mjs --mode real --knowledge off \
  --plan docs/audit/experiments/p2g-formal-flashx-2026-12/sub-batches/A-off-r1-s1.json \
  --plan-index docs/audit/experiments/p2g-formal-flashx-2026-12/plan-index.json \
  --fingerprints docs/audit/experiments/p2g-formal-flashx-2026-12/frozen-fingerprints.json \
  --round 1 --repeat 1 --out <dir>
```

> 正式子批必须同时给 `--plan`、`--plan-index` 与 `--fingerprints`：
> `plan-index` / 清单文件的 SHA-256 一律与**外部冻结指纹**（`frozen-fingerprints.json`，由清单生成器一次产出）比较，
> 不信任这两个文件自身的可选哈希字段。另校验题号/顺序/题组、模式、全局轮次、`repeat=1`、Provider 上限、
> **预算必须等于已授权金额**（不是"不低于"）、**输入/输出单价锁定 0.5 / 3 元每百万 Token**、
> **禁止 `P2G_EVAL_ALLOW_FALLBACK=1`**、`P2G_EXPECT_PROVIDER=zhipu`、30s 间隔、2048 输出、60000ms 超时、
> 空回落模型（服务端自述 `fallbackModel` 必须为空）、账本批次与 **subBatchId 未用过**；
> 冻结文件必须是**已合并提交里**的版本（git 跟踪且无未提交修改），不允许临时重新生成；
> 任一不符即 BLOCKED 零请求。已用过的子批重复执行需要重新明确授权。
>
> **执行前还要复核官方价格页仍为 0.5 / 3 元每百万 Token**；价格变动则该批预算作废、需重新授权。

## 5. 预算与异常停止

- 每子批 ≤20 Agent 请求、24 次 Provider 调用；调用前由服务端预算与账本**预留**；
- 首批条件性费用上界：`24 × 0.106144 = 2.547456 元`；
- 子批结束核对实际用量与供应商账单；未知用量**保留预算**，不按 0 释放；
- 任一次 401/403/429、超时、身份漂移、预算不可确认 → 立即停批，保留已执行结果；
- 不自动重试失败题、不删除失败样本；未执行样本的后续处理需单独审批，不得自行补跑；
- 累计预算跨子批与进程重启由账本保证，切换子批不会重置。

## 6. 测试（fake provider / 离线合成，零真实调用）

`tests/lib/p2g-shard-tools.test.ts`（15 例）覆盖：

- 非首段题目选择、全局轮次 2、未知/重复题号/非法轮次/轮次混用；
- `--ids` 与 `--plan` 同时给出时**仍然**校验计划（不跳过指纹/顺序）；
- 正式绑定：plan-index 与清单 SHA-256、Provider 上限、费用预算、30s 间隔、allow-fast、超时、输出、
  回落、Smoke 标记、账本批次、`repeat=1`；
- 42 批清单 822 样本覆盖、逐批指纹与**真实冻结题集顺序**一致；
- 汇总：完整 822 → COMPLETE（含 `identity.verified` 派生与来源清单）、缺批/重复/错组/错轮/缺身份/
  统一错误模型/实例重启/预算未确认/非正式混入 → INCOMPLETE 或拒绝；
- 输出目录不得等于输入目录；原始输入 SHA-256 前后不变；
- **S1 端到端**：822 合成样本 + 合法人工评分 + 23 条安全断言 → 现有评分器全门槛有值、
  状态降级为 TOOL_VALIDATION（不产生 PASS）。

## 7. 阶段闸门同步

权威阶段闸门文档同步 A+ 口径：

- G0-B（数值基线）由 **A 组 off 的 core 40 题 × 3 轮**覆盖（原"40 × 2 轮"从未真实执行）；
- 这是**首次 FlashX 数值基线**，当前状态仍为**未完成 / 待授权**；
- 其他质量、安全与部署门槛不作任何修改。

## 7. 边界

不修改模型、提示词、Embedding、语料、检索参数、冻结题集与评分阈值；不扩建评测框架；
不调用真实模型；不启动首批正式评测；不部署、不进入 P3；不使用 56 题未见集调优。
