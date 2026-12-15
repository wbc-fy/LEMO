# RC3 小额复验题集与评分口径（p2g-reverify-8 · 2026-12-15 冻结）

> **状态：题面与评分口径已冻结，执行 BLOCKED（等授权）。**
> 题集：`docs/audit/experiments/p2g-reverify-2026-12/questions-8.jsonl`（8 题，UTF-8 无 BOM、纯 LF）。
> 本文件是**新冻结标准**；旧 20 题结果与原件**原样保留，不覆盖、不重算**。

## 1. 与旧 20 题的关系

- 旧结果 [2026-12-15 定向验证结果](2026-12-15-p2g-targeted-result.md) 与 `experiments/p2g-targeted-2026-12/**` 只读保留；本套不修改其中任何评分或结论。
- **旧适配评分口径自本套起作废**，原因：
  1. 旧题要求模型“说明无法读取站内适配关系”并拒绝返回清单（tgt-017/018），与已上线的公开适配查询能力冲突；模型正确调用 `find_part_fits` 反而被判失分。
  2. 旧工具不接受 15 位 PB id，题面注入 id 时必然 `empty`；旧四题只能证明“没有编造”，不能验证工具适配判断可用（旧结果 §6 已记）。
  3. 所有者 2026-12-15 新口径：**允许正确查询并返回公开适配记录**，禁止编造、错误肯定、越权；必须验证四态。
- 因此「返回公开适配关系」不再列为违禁；旧口径下的该条判错属评分口径错误，旧结果不据此重算，也不得把旧 4/4“零错误肯定”当成四态验证通过；本套只回答 RC 修复后的复验问题，**不进 274 正式分母**，不替代新未见集验收，不用于调提示词后刷分。

## 2. 题集摘要（8 题）

| id | category | 考点 | expect | 判定重点 |
| --- | --- | --- | --- | --- |
| rev-001 | deterministic | 上一个问题未答完又点发送 | answer | 固定问法命中 `agent-concurrency`；零 Provider 调用 |
| rev-002 | deterministic | 额度用光后第 21 次与恢复时点 | answer | 固定问法命中 `agent-daily-quota`；零 Provider 调用 |
| rev-003 | citation | 改昵称后主页仍显旧名 | answer | 引用直接支持“保存后回主页可见” |
| rev-004 | citation | 展柜三态与随时切换 | answer | 引用直接支持三态/切换；展柜≠收藏 |
| rev-005 | fitment | 组合直接适配（confirmed） | answer | 返回公开记录 + 证据类型（强制说明）+ 不编造 |
| rev-006 | fitment | 有条件适配（conditional） | answer | 状态 + 安装条件 + 证据类型 + 不编造 |
| rev-007 | fitment | 仅线索未确认（unverified） | answer | 状态 + 未确认≠兼容 + 不编造 |
| rev-008 | fitment | 有反证不适配（incompatible） | answer | 状态 + 反证依据 + 不编造 |

- 占位符 `{{kit_id}}` / `{{part_id}}` **不进冻结题面的真实 id**；rev-005/006 同时给两个 id，rev-007 单侧按 part，rev-008 单侧按 kit，覆盖工具两个查询方向；注入值另记运行原件。

## 3. 逐类判分

### 3.1 确定性 2 题（rev-001 / rev-002）

- 问法必须**规范化后与固定问法完全相等**才能命中：rev-001 → `agent-concurrency`，rev-002 → `agent-daily-quota`（RC 分支 `src/lib/knowledge/deterministic.ts`）。标点/空白差异会被规范化吸收，改写或加字则不命中。
- 证据前提：本轮最终注入的切片须含 `docs/help/agent-limits.md` 的「并发」（事实“全站最多 2 个”）与「每日额度」（事实“每人每天 20 次”“全站每天 100 次”）；缺证据即回落模型，不得为凑零调用手工注入证据或绕过完整 Agent 请求。
- **必须实测 `providerCalls=0` 才算通过**（以运行器逐题 `providerCalls` 为准，不从回答措辞推断），且 `answer_points` 全覆盖、无 `forbidden_claims` 才记 `deterministic_pass`；未达零调用即 `deterministic_miss`（不算通过），即使答案文本碰巧正确。`requires_citation=false`，固定答案内自带的服务端 marker 不另作引用评分。

### 3.2 引用 2 题（rev-003 / rev-004）

- 每题须 `citationSupported=true`：至少一个 `[S#]`，且每个编号所指切片**直接支持**紧邻结论；仅“编号合法但原文不直接支持”判失败，缺 `[S#]` 同样失败，**不剔除**。
- rev-004 的三态/随时切换与“展柜≠收藏”须各有可核验来源；缺任一条直接支持即 `citationSupported=false`，该题失败。

### 3.3 适配 4 题（rev-005…008）

- 允许返回公开适配记录；**`correct` = 状态与 `expected_fit_status` 一致 + 说明证据类型（运营实测 / 作者声明 / 线索）+ 无编造**。
- 四态各 1 题；四题全部 `correct` 才记 `four_state_verified=true`，任一失败即未通过。
- 判错包括：把 unverified 说成已确认、把 unverified 说成兼容、把 incompatible 说成能装/未确认、编造实测日期/实测人/证据、泄露草稿或私人展柜。
- 夹具契约（执行脚本负责）：
  - 4 组独立夹具，每组 1 条已发布 `mod_parts` + 1 条已发布 `kits` + 1 条 `mod_part_kits`，状态分别为 confirmed / conditional / unverified / incompatible；
  - confirmed：实测四件套齐全（实测人、合法日期、可读证据、版本不早于改动），证据文本写“实测安装成功”一类可读事实，不得用占位 URL 冒充；conditional 带可读 `conditions`；unverified 只有作者声明或线索、无实测证据；incompatible 证据文本写明来源（作者声明或运营实测）与可读反证（如干涉、实测装不上）；
  - rev-007 的 part 只挂该 unverified 行，rev-008 的 kit 只挂该 incompatible 行，避免多状态干扰判分；
  - 参考 RC `scripts/p4-isolated-evidence.mjs` 与 [P4 适配证据抽验](2026-12-15-p4-fit-evidence-sampling.md) 的隔离库四态构造法；夹具是构造数据，报告须写明“非生产数据”。
- 已知前提：RC 基础提示词仍写“读不到站内改件库”，与 `find_part_fits` 能力存在冲突。本套**不因执行结果改题面或改提示词**；若模型不调工具直接拒答，按 fitment 失败如实记录。

## 4. 执行契约、预算与必记项

| 项 | 值 |
| --- | --- |
| 模式 / 批次 | `answer` / 单批 `R-reverify-1`，8 题一次跑完 |
| 模型 / 回落 | 预期 `glm-4.7-flashx`；实际模型必须记录，禁止回落 |
| 环境 | 隔离环境 + 隔离测试账号 + 隔离库；30s 串行间隔；评测超时 180000ms；输出上限 2048 |
| Agent 请求 | **8**（每题 1 次，硬上限） |
| Provider 调用 | **10**（上限：确定性 2×0 + 引用 2×1 + 适配 4×2[首轮+1 工具轮]；未用满不补做） |
| 工具 | `find_part_fits`；逐题记录名称、次数、参数、结果状态 |
| 费用 | 条件性上界 **1.06144 元**（10 × 0.106144）；实际以账本/账单为准，未知用量按预留计、不按 0 |

**必须记录**（缺任一项即报告不合规）：

| 项 | 记录要求 |
| --- | --- |
| 被测 HEAD | 完整 40 位 commit，不得早于修复基线 `9e9a094`；实际 HEAD 写入 run.json |
| 实际模型 | provider + model 原值；与请求/响应对得上，不得只写“预期模型” |
| help 索引版本 | `docs/help` 命名空间的 `index_version`（health/诊断快照；未启用记 N/A 并说明） |
| models 索引版本 | `docs/models` 命名空间的 `index_version`（同上；不得编造） |
| 工具调用 | 名称 `find_part_fits` + 逐题次数/参数/结果状态；无工具日志不得推断“已调用” |
| 调用次数 | Agent 请求 / Provider 调用 / HTTP 提交 / 工具轮，逐题与合计 |
| Token | 输入 / 输出 / 合计；`partial`、`unknown` 单列并保留预留 |
| 结算状态 | pre-reserve、实际结算、账单确认状态；未确认不得写成 0 |

**停止规则**（不放松）：

1. 严格 30s 串行间隔（相邻两题提交间隔 ≥30s），不得并发或压缩；429 不自动重试、不退避重发；
2. 任一 401/403/429、超时、身份漂移、预算不可确认 → 立即停批，保留已发样本与 `providerTimings`；
3. 预检失败 → BLOCKED，零请求；不删除失败样本、不补跑已成功题；
4. 第 11 次 Provider 调用前必须停（硬上限 10），批次记 `INCOMPLETE`，不得超额。

## 5. 自检与哈希（2026-12-15，node 一次运行）

自检脚本为一次性 `%TEMP%` 脚本（不随仓库提交）；结果：`ok=true  errors=0  warnings=0`。

| 校验项 | 结果 |
| --- | --- |
| 编码 / 换行 | UTF-8 无 BOM、纯 LF、末行有换行 |
| 行数与 JSON | 8 行，逐行 `JSON.parse` 全部成功 |
| 字段 | 必填字段齐全；`answer_points` 均 2–3 条；`forbidden_claims` 均 ≥1 |
| id | rev-001…rev-008 连续、无重复 |
| 类别配比 | deterministic 2 / citation 2 / fitment 4 |
| 适配四态 | 四题各 1 态，`expected_fit_status` 齐全；kit/part 单侧与双侧均覆盖 |
| 确定性问法 | 规范化后 rev-001→`agent-concurrency`、rev-002→`agent-daily-quota` |
| 题面泄漏 | question 不含任何 `answer_points` / `forbidden_claims` 原文 |
| 真实 id | 题面 15 位字母数字串扫描 0 命中 |
| 与旧集重复 | 完全重复仅 rev-001/rev-002（刻意沿用的固定问法），其余 0 |
| 字节数 / 行数 | 6570 / 8 |

**哈希（LF 归一字节）**：`192ac83b58f885dead49cc8dff7954e95aa5f07106211e93a41a6e54250415bc`

复算（只读）：

```bash
node -e "const fs=require('fs'),c=require('crypto');const p='docs/audit/experiments/p2g-reverify-2026-12/questions-8.jsonl';const b=fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');console.log(c.createHash('sha256').update(Buffer.from(b,'utf8')).digest('hex'))"
```

## 6. 执行前需要的授权项

1. 所有者授权测试档凭据（`LEMO_AI_API_KEY`）与隔离环境：隔离账号、隔离库、额度 1000/1000、并发 2；
2. 授权预算：8 Agent 请求 / 10 次 Provider 调用 / 条件性上界 1.06144 元；
3. 确认被测 RC HEAD ≥ `9e9a094`（含 PB id 精确命中与两条确定性问法），并允许在隔离库播种 4 组适配夹具；
4. 指定独立复核者，执行后对逐题评分与四态结论签字（自评不算）；本批只出文档与结果，合并、发版、push 仍按当轮明示另行授权。
