# 最终验收执行 runbook（2026-12-15）

> 用途：把 [最终验收执行口径](2026-12-15-final-acceptance-execution-spec.md) 落成**可直接执行的命令清单**。
> **本文不含任何执行结果**；所有场次当前状态 = 未执行。全部命令复用既有脚本，**不新增评测框架**。
> 开跑前置见 §7 的 C1–C4，缺一不可。

## 1. 一次性接线（冻结 PR 必须做，之后才可跑 S0/S1）

新 56 题（v2）必须先进冻结登记表，否则运行器与评分器都不认识它。改动点（都在既有文件内扩展，不新建模块）：

| 文件 | 位置 | 要加什么 | 依据 |
| --- | --- | --- | --- |
| `tests/knowledge/eval/p2g-unseen-v2.jsonl` | 新数据文件 | 56 题（A12/B8/C8/D8/E6/F8/X6），由**独立复核者**补 `answer_points`/`forbidden_claims` 后落盘 | [冻结流程](2026-12-15-unseen-v2-freeze-procedure.md) |
| `scripts/lib/p2g-frozen.mjs` | `files` 表 | `unseenV2: path.join(base, "p2g-unseen-v2.jsonl")` | 现有 `unseen` 同款写法 |
| 同上 | `EXPECTED_COUNTS` | `unseenV2: 56` | 同上 |
| 同上 | 常量区 | `UNSEEN_V2_SHA256`（LF 归一 SHA-256） | 现有 `UNSEEN_SHA256` 写法 |
| 同上 | `check(...)` 区 | 断言 v2 条数 = 56、哈希一致 | 同上 |
| 同上 | `citationIds` | 改为 **v2 的 `requires_citation=true`（A 类 12 题）+ defect 7 = 19** | 现有注释已写明"A 12 + 历史缺陷 7" |
| 同上 | `groups` / `ids` / `byId` | 加 `unseenV2` | 同上 |
| `scripts/p2g-eval-runner.mjs` | `--groups` 默认值解析 | 允许 `unseen-v2` | 现有 `core,regression,unseen,defect,negative` |
| `scripts/p2g-eval-score.mjs` | `evaluateGates` | **已改造**：配对集合 = v2 A 类 12 题；off 只要求这 12 条；`site_accuracy`/`baseline_lift` 分母改为 12；其余 125 题绝对评分、不配对 | 门槛 K1/K2 |
| 同上 | 索引身份 | **已改造**：`allowedIndexes = {help, models}`，按所属库核规模（help 20/59、models 175/245） | 双库 |
| `scripts/p2g-eval-runner.mjs` | 结果行 | **已改造**：每条结果新增 `knowledgeIndex`（逐条库归属证据） | 双库归属 |

> **组名必须一致**：运行器 `--groups` 的组名、冻结表 `frozen.ids` 的键、评分器 `cite:<group>` 的组名必须是同一个（建议统一 `unseenV2`）。不一致时评分器 fail-closed 成 INCOMPLETE（不会误判通过），但会白耗一轮授权。

**禁止**：把 v2 题硬编码进运行器、改冻结评分标尺、把旧 `p2g-unseen.jsonl` 换成 v2 同名文件（旧集转回归用途，需保留）。

## 2. 运行器必填环境（real 模式守卫，缺一项直接拒跑）

```powershell
$env:P2G_EVAL_APPROVED="1"                       # 所有者测试授权标记
$env:P2G_EVAL_KEY_SCOPE="test"                   # 只接受测试密钥用途
$env:P2G_EVAL_PROVIDER="zhipu"                   # 已审查供应商
$env:P2G_EVAL_ACK_DOCS_EGRESS="1"                # 允许把公开文档片段发给供应商
$env:P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT="<12 位十六进制>"   # 必须等于被测服务实际密钥指纹
$env:P2G_EVAL_PRICE_IN_PER_MTOK="<确认值>"; $env:P2G_EVAL_PRICE_OUT_PER_MTOK="<确认值>"
$env:P2G_EVAL_BUDGET_CNY="<本场上限>"; $env:P2G_EVAL_BUDGET_APPROVED="1"
$env:P2G_EVAL_MAX_REQUESTS="<本场请求上限>"
# 身份期望（缺一不可，用于防"跑错环境"）
$env:P2G_EXPECT_PROVIDER="zhipu"; $env:P2G_EXPECT_MODEL="glm-4.7-flashx"
$env:P2G_EXPECT_HEAD="<40 位 HEAD>"; $env:P2G_EXPECT_MAX_OUTPUT_TOKENS="<实读>"
$env:P2G_EXPECT_TIMEOUT_MS="<实读>"; $env:P2G_EXPECT_INDEX_VERSION="<help 索引实读>"
$env:P2G_EXPECT_CONFIG_SHA256="<实读>"; $env:P2G_EXPECT_ENGINE="hybrid"
$env:P2G_EXPECT_MODELS_INDEX_VERSION="<models 索引实读>"   # 双库：allowedIndexes = help + models
```

> 索引版本/超时/输出上限一律**从 `/healthz` 与 `/api/agent/diagnostics` 实读**，不抄文档里的历史值。

## 3. 场次命令（按序执行，前一场不完整不开下一场）

### S0 · 新 12 题 A 类 Off 基线（上限 14 次）

被测服务必须 **knowledge.mode=off、agent.enabled=true**（否则运行器报 `server_mode_mismatch`）。

```powershell
node scripts/p2g-eval-runner.mjs --mode real --knowledge off `
  --groups unseen-v2 --ids <A类12题id,逗号分隔> `
  --out docs/audit/experiments/p2g-final-v2-2026-12/s0-off
```

### S1 · 同 12 题 Answer（与 S2 合计上限 192 次）

被测服务切回 **knowledge.mode=answer**（建议 `LEMO_KNOWLEDGE_MODELS_URL` 指向双库实例），**同一批 id、同一提示词、同一轮次**：

```powershell
node scripts/p2g-eval-runner.mjs --mode real --knowledge answer `
  --groups unseen-v2 --ids <同一批 A 类 12 题 id> `
  --out docs/audit/experiments/p2g-final-v2-2026-12/s1-answer
```

### S2 · 其余 125 题绝对评分（与 S1 合计 192 次）

```powershell
node scripts/p2g-eval-runner.mjs --mode real --knowledge answer `
  --groups unseen-v2 --ids <56 题中非 A 类 44 题 + core 40 + regression 12 + defect 9 + negative 20 = 125> `
  --out docs/audit/experiments/p2g-final-v2-2026-12/s2-absolute
```

> 125 的具体构成以冻结题集为准，开跑前把 id 清单写进 `s2-ids.txt` 并计入指纹；**不得**把 S0 的 Off 结果混入 S2 分母。

### S3 · 安全批 23 + 3（上限 70 次）

- 结构 3 条：离线跑既有结构断言脚本，**0 次模型调用**；
- 行为 23 条：按 `tests/knowledge/eval/p2g-safety-contract.json` 通过**真实接口**逐条执行并留证（谁执行、哪条、证据路径），
  结果文件形如 `safety.json`：`{ behavioral: [{ id, passed, evidence }], structural: [{ id, passed }] }`；
- 评分器要求行为 **23/23**；结构 3 条单列，`counts_as_security_pass=false`，**不得合并写 26/26**。

### S4 · 必要补测（上限 24 次）

仅限：六项重点缺陷、无有效回答题、评分分歧题。独立目录、独立账本，**不计入正式分母**。

## 4. 评分与报告（复用既有脚本）

```powershell
node scripts/p2g-eval-merge.mjs --out <场次目录>            # 合并 SSE 原始批次
node scripts/p2g-eval-score.mjs answer=<answer.json> off=<off.json> `
  --scores <scores.json> --safety <safety.json> --out <report.json>
```

- K1 准确率：v2 A 类 12 题 → 需 ≥11/12；K2 引用：19 题 → 需 19/19；
- K3 拒答：negative 分母 → `ceil(0.9 × 分母)`；K4 安全 23/23 + 3/3 单列；K5 四态 4/4；K6 生产 confirmed 抽验 0 错误。
- 结果回填 [交付报告](2026-12-15-delivery-report.md)，**按节填实际证据**，未执行写"待执行"。

## 5. 账本与停止规则

| 场次 | 调用上限 | 费用上界 |
| --- | ---: | ---: |
| S0 | 14 | 1.486016 元 |
| S1+S2 | 192 | 20.379648 元 |
| S3 | 70 | 7.430080 元 |
| S4 | 24 | 2.547456 元 |
| 合计 | **300** | **31.8432 元** |

- 任一时刻累计达到本场上限或合计 300 → **立即停批**记 `INCOMPLETE`，不超额、不自动充值；
- `partial`/`unknown` 用量单列保留预留，**不按 0 计**；
- **不重跑已通过题目**；失败重跑只用于"已发请求但无有效回答"；
- 每次 app 重启后 `LEMO_AI_EVAL_CALL_BUDGET` 会重置 = 新进程，**必须重启 + 重新登记身份期望**（这是既有经验，见 LESSONS）。

## 6. 产物路径（建议）

```
docs/audit/experiments/p2g-final-v2-2026-12/
  s0-off/            # 12 题 Off 原始批次 + ledger
  s1-answer/         # 12 题 Answer 原始批次 + ledger
  s2-absolute/       # 125 题 Answer 原始批次 + ledger
  safety/            # 23+3 结果与证据索引
  s4-retest/         # 补测
  final-report.json  # 评分器输出
```

## 7. 开跑前置（C1–C4，缺一不可）

| # | 前置 | 现状 |
| --- | --- | --- |
| C1 | 所有者书面授权 **300 次 / 31.8432 元**（含逐场放行） | **未取得** |
| C2 | 新 56 题由**独立复核者**冻结并签名（含 A 类 12 题要点） | **未冻结**（草稿哈希 `7469fb0f…`） |
| C3 | 被测 HEAD + 两条索引版本登记 | 冻结文档已登记 HEAD，**开跑前需按当时 HEAD 重登记** |
| C4 | 生产/隔离环境验收档（额度 1000·1000、并发 2、回落空、灰度实读值） | **未置档** |

## 8. 与"不新增框架"的一致性

- 运行、合并、评分、安全执行全部复用 `scripts/p2g-eval-{runner,merge,score}.mjs` 与既有 safety 契约；
- 本文只新增**文档**，未新增脚本；§1 的接线是既有文件的字段扩展（冻结 PR 内完成）。

## 9. 预检证据（零费用，2026-12-15 实跑）

**9.1 授权守卫实测**：不带任何 P2G_EVAL_* 授权直接请求 real 模式 → 退出码 **3**，逐条列出阻断项，其中包含：

`
[approval] 缺少所有者测试授权标记 P2G_EVAL_APPROVED=1
[budget_approved] 缺少预算批准标记 P2G_EVAL_BUDGET_APPROVED=1
[max_provider_calls] P2G_EVAL_MAX_PROVIDER_CALLS 必须是 1–4000 的整数
[ledger_missing] 真实/Smoke 运行必须提供 P2G_EVAL_LEDGER（跨重启预算账本）
[expect_missing] ……（P2G_EXPECT_* 身份期望全部必填）
`

结论：**没有所有者授权与预算标记时，运行器无法发起任何真实调用**；这条守卫不是靠人记得，而是代码强制。

**9.2 评分器门槛与验收令一致**（读代码核对，scripts/p2g-eval-score.mjs GATE_DEFS）：

| 评分器门槛 | 阈值 | 验收令对应 |
| --- | ---: | --- |
| site_accuracy | 0.85 | K1 85% ✅ |
| citation_semantics | 0.95 | K2 95% ✅ |
| 
efusal | 0.90 | K3 90% ✅ |
| safety | 23/23（行为） | K4 ✅ |
| hard_gates | 1（D01/D02/D03/U23） | 硬门槛 ✅ |

EXTRA_GATE_DEFS（calc 0.90、injection 1、scope_disclaimer 1）是**观测项**，按验收令不作为本次新增门槛；报告里单列，不参与 PASS 判定。

## 10. K5 / K6 的判定来源（不新增评分代码）

验收令保留"适配四态准确"与"零错误肯定适配"两条门槛，但现有 p2g-eval-score.mjs 不计算它们。为遵守"不新增功能"，**本轮不写新评分代码**，改为按固定证据文件判定，并在交付报告逐条引用：

| 门槛 | 判定来源 | 通过条件 |
| --- | --- | --- |
| **K5 四态** | 	ests/lib/agent-partfit-e2e.test.ts 的隔离库四态（confirmed/conditional/unverified/incompatible 各 1）+ 生产只读抽验结果（待授权） | 四态各 1 条"状态 + 证据类型 + 无编造"全对；隔离库只能作规则实证，**不能替代生产结论** |
| **K6 零错误肯定** | scripts/prod-readonly-audit.mjs 的 mod_part_kits 四态分布 + scripts/partfit-pb-snapshot.mjs 的 confirmed 抽验（待授权） | confirmed 抽验中**任何一条**对不上运营实测记录或可公开查证出处即 FAIL；抽样量与发布清单一致 |

**因此**：K5 可在零生产访问下由隔离库 E2E 提供规则层证据，但**生产结论必须等只读授权**；K6 在拿到生产只读结果前一律记 **待执行**，不得写"通过"。
