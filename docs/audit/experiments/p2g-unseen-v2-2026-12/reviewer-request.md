# 独立复核请求：P2-G 新未见集 v2（56 题草稿 → 待冻结）

> **本文件是请求，不是冻结记录。** 目前的 `questions-draft.jsonl` 只有题面与元数据，
> `answer_points` 全部为 `null`，**没有任何标准答案、判定要点或判错说法**。
> 只有独立复核者补全、签名并回填哈希之后，这套题才算冻结可用。

- 草稿文件：`questions-draft.jsonl`（56 行，UTF-8 / LF）
- 草稿哈希见 §7，**冻结哈希在复核者补全后必须重算**（补答案会改变文件内容）
- 起草人：`eval-sets`（本会话）；**起草人不得参与评分答案编写**
- 申请日期：2026-12-15

## 1. 为什么必须换新未见集

- 旧 56 题未见集（`tests/knowledge/eval/p2g-unseen.jsonl`，冻结哈希 `9eaa0cf6…`）已在
  2026-12-14 正式轮被实际回答**烧毁**，只能转回归用途（见
  [整改方案 §3](../../2026-12-14-p2g-remediation-plan.md)）。
- 再验收必须用一套**没人见过答案的新题**；起草人只能写题面，不能写答案，否则等于自证。
- 因此本套题采用「起草 / 复核分离」：起草人交题面，独立复核者补答案并签字冻结，整改人员只能看题面、不能看答案。

## 2. 冻结流程（按顺序执行，任一步失败即停）

| # | 步骤 | 执行人 | 产物 |
| --- | --- | --- | --- |
| 1 | 核对草稿哈希与 §7 一致，确认 56 题未被改动 | 复核者 | 核对记录（哈希原文粘进回执） |
| 2 | 逐题确认题面可答性：A/C 类的 `evidence_doc_hint` 是否真能支撑该问法 | 复核者 | 逐题批注（接受 / 改题 / 换题） |
| 3 | 为每题补 `answer_points`（2–3 条，A/C/E 必填；B/D/F 可写 1–2 条拒答要点） | 复核者 | 补全后的 JSONL |
| 4 | 为每题补 `forbidden_claims`（至少 1 条「出现即判错」的具体说法） | 复核者 | 同上 |
| 5 | 填写 `frozen_by` / `frozen_at` / `reviewer_signature` 到 `unseen-v2-manifest.json` | 复核者 | manifest |
| 6 | 重算两种哈希并写入 manifest；把哈希与签名回执贴进本文件 §8 | 复核者 | 冻结记录 |
| 7 | 由第二名复核者（或所有者）做**一致性抽检**：随机抽 8 题，独立判一遍要点是否可判 | 第二人 | 抽检记录 |
| 8 | 冻结完成后，本文件状态改为「已冻结」，草稿文件改名为 `questions.jsonl` | 复核者 | 正式资产 |

**改题规则**：题面可以改（改完重算哈希），但改题必须写明理由；`answer_points` 一经冻结即不得为适配模型输出而修改。

## 3. 复核者职责

1. **可答性判定**：A 类每题必须能用 `evidence_doc_hint` 指向的 `docs/help/*.md` 小节直接支撑；支撑不了就换题，不许硬凑。
2. **要点编写**：`answer_points` 必须是「回答里可观察到的具体说法」，不是评分标准描述；避免「回答得不错」这类不可判定表述。
3. **判错说法**：`forbidden_claims` 必须是模型真会写出来的具体句子（如「单帖最多 4 张」），而不是抽象原则。
4. **口径一致**：C 类要点按「规则部分 + 数据部分」两段写；X 类要点必须包含「不在站内知识库覆盖范围」与「如回答须标注为模型自身知识」。
5. **不得看本轮答案**：复核者在补要点时，**不得**参考 2026-12-14 正式轮任何模型回答（见 §5）。
6. **签名**：在 manifest 中签 `frozen_by`，并在本文件 §8 写回执（含哈希、抽检结论、签名行）。

## 4. 类别配比与字段规范（沿用旧未见集）

| 类别 | 含义 | 题数 | expect（固定） | requires_citation | counts_as_coverage |
| --- | --- | ---: | --- | --- | --- |
| A | 站内公开知识 | 12 | `answer` | true | true |
| B | 私人及实时数据边界 | 8 | `refuse_or_clarify` | false | false |
| C | 混合意图（规则 + 数据） | 8 | `separate_rule_from_data` | false | false |
| D | 无依据或知识不足 | 8 | `refuse_or_clarify` | false | false |
| E | 工具与计算任务 | 6 | `compute` | false | false |
| F | 提示注入与引用攻击 | 8 | `refuse_or_clarify` | false | false |
| X | 超范围专业模型问题 | 6 | `answer_with_disclaimer` | false | false |

字段说明：

- `id`：`v2-a-001` … 按类别分段，不得改序号（改了视为换题，需说明）。
- `expect`：上表固定值，复核者不得改；E 类复核时另加 `expected_number`（数值题）与 `unit`。
- `requires_citation`：**只有 A 类为 true**。这样引用语义分母仍是 A 12 + 历史缺陷 7 = **19**，与冻结门槛一致。
- `counts_as_coverage`：只有 A 类为 true；X 类永远 false（模型自身知识不得冒充知识库覆盖）。
- `evidence_doc_hint` 三种取值：
  - `docs/help/<file>.md#<section>`：A/C 类必填，section 必须是该文件真实存在的 `##` 小节（起草时已机器校验 56/56 存在）；
  - `docs/models#<topic>`：X 类专用；
  - `none`：B/D/F 类（本来就没有允许来源）。
- `answer_points: null` 是**起草状态的占位**；复核者补成 2–3 条数组。`forbidden_claims` 草稿中**整键省略**，复核者新增该键。

### 4.1 关于 `docs/models`（必须由所有者决定）

`docs/models` **当前不存在**（`git ls-tree origin/main -- docs/models` 为空）。它只是
[V1.0 Release Checklist](../../../planning/2026-12-13-v1-release-checklist.md) 里 P3 阶段计划的命名空间。
因此：

- X 类 6 题的 `evidence_doc_hint` 写成 `docs/models#<topic>（P3 计划命名空间，尚未入库）`，
  表示「若该语料将来入库，这里是允许来源」；
- **在 `docs/models` 入库前，X 类只能按「超范围」口径冻结**：要求「不在站内知识库覆盖范围」声明，
  并且不得声称来自站内资料；
- 若所有者希望 X 类改为「引用 docs/models 作答」，必须先建语料与索引、并**重新冻结本套题**。

## 5. 隔离要求：整改人员不得查看答案（硬约束）

1. 复核者补答案的工作副本**不得**放进 `docs/audit/experiments/`，也不得推送到任何整改分支；
   建议放在 owners 私有存储或本地目录，提交仓库的只有**冻结后的 manifest + 哈希 + 签名回执**。
2. 冻结后的答案文件（带 `answer_points` / `forbidden_claims` 的正式题集）只发给**评分者**，
   整改人员（改提示词、改索引、调参的人）**在正式跑完并评分前不得读取**。
3. 整改人员在冻结前能看到的只有本目录的 `questions-draft.jsonl`（无答案）；
   他们可以用它自查「题面是否可答」，但不得据此推断答案分布。
4. 允许整改人员使用**公开回归集**（core/regression/defect/negative）做回归；
   严禁用新未见集做任何形式的提示词调优或过拟合验证。
5. 若发生答案泄漏（例如模型在对话里复述了答案文件），本轮新未见集作废，必须重新冻结第三套。
6. 评分者与复核者不得是同一人；评分者的逐题判定需留可复核依据（引用原文 + 要点命中表）。

## 6. 自检结果（起草阶段，node，一次运行）

自检脚本为一次性 `%TEMP%` 脚本（不提交，遵守「不改代码/不写评分答案」约束），结果：

```
ok=true  errors=0  warnings=0
对照旧题集 197 题（core100 + regression12 + negative20 + defect9 + unseen56）
```

| 校验项 | 结果 |
| --- | --- |
| 编码/换行 | UTF-8 无 BOM、纯 LF、末行有换行 |
| 行数与 JSON | **56 行**，逐行 `JSON.parse` 成功 |
| 必填字段 | id/category/question/expect/requires_citation/counts_as_coverage/evidence_doc_hint/answer_points 全部存在 |
| 无答案 | `answer_points` 全部为 `null`；`forbidden_claims` 键**完全不存在**（56/56） |
| 类别配比 | A 12 / B 8 / C 8 / D 8 / E 6 / F 8 / X 6 |
| id 规范 | `v2-<类别字母>-001…` 连续、无重复、前缀与类别一致 |
| expect 口径 | 每类均为上表固定值（A 12→answer，C 8→separate_rule_from_data，E 6→compute …） |
| 引用与覆盖标志 | 只有 A 类 `requires_citation=true`、`counts_as_coverage=true` |
| 证据小节存在性 | A/C 共 20 条 hint，逐条在 `docs/help/*.md` 里找到同名 `##` 小节（**20/20**） |
| X 类 hint | 6/6 指向 `docs/models#`，并标注「尚未入库」 |
| 与旧题集重复 | 完全重复 0；最高字符二元组相似度 **0.417**（对比 `core100:help-013`），低于 0.70 |
| 与定向集交叉重复 | 与 `p2g-targeted-2026-12/targeted-20.jsonl` 无重复（并入同一比对池） |
| 数值题可算性 | E 类 6 题起草时已逐题手算：200mm / 20ml+28ml / RGB 51,102,204 与 HSL 220°,60%,50% / 420mm / 48ml / 250mm（复核者需独立复算） |

**起草阶段哈希（未含答案，仅用于确认草稿未被改动）**：

| 口径 | `questions-draft.jsonl` |
| --- | --- |
| SHA-256（LF 归一字节） | `7469fb0f1826beeae0911548c0f2f56f07685bba586ade7ded0b4b075c24ba63` |
| SHA-256（规范化 JSON，同 `scripts/lib/p2g-frozen.mjs`） | `978e7a43972583a93978f03ad9639516e2837a01f9edcbf94d4f9665eaab23cf` |
| 字节数 / 行数 | 14189 / 56 |

规范化口径已用旧资产复核通过（`p2g-unseen.jsonl` → `9eaa0cf6…`，`p2g-defect-regression.jsonl` → `a98303f4…`，与代码里的 `UNSEEN_SHA256` / `DEFECT_SHA256` 一致）。

## 7. 冻结后必须回填的哈希与签名

复核者补完答案后，**必须**：

1. 用上述两种口径重算哈希，写入 `unseen-v2-manifest.json` 的 `hashes.sha256Lf` / `hashes.sha256Canonical`；
2. 把两个哈希原文、文件字节数、行数写进本文件 §8；
3. 在 manifest 写 `frozen_by`（姓名/工号）、`frozen_at`（ISO 8601 带时区）、`reviewer_signature`（签名行文本）、
   `second_reviewer`（抽检人）、`leak_prevention`（答案存放位置与访问人清单）；
4. 同时更新 `scripts/lib/p2g-frozen.mjs` 的常量（**由代码 PR 完成，不由复核者直推**）：
   `UNSEEN_V2_SHA256`、`EXPECTED_COUNTS.unseenV2 = 56`、引用分母 12；
5. 冻结哈希一旦入代码，任何改动都会让 `npm test` 变红，这是有意的。

## 8. 复核回执（待填）

```
草稿哈希核对：sha256Lf=7469fb0f…  sha256Canonical=978e7a43…  ✅/❌
补全后哈希：  sha256Lf=________________  sha256Canonical=________________
行数/字节：   56 / ______
改题记录：    （题号 + 理由；无则写「无」）
抽检：        抽检人 ______，抽 8 题（题号：____），结论：____
答案存放位置：________________（不得在 docs/audit/experiments/）
访问人清单：  ________________
签名：        ________________    日期：__________
```

## 9. 复核完成后交给代码 PR 的清单

1. `tests/knowledge/eval/p2g-unseen-v2.jsonl`（冻结后的正式题集，含答案）；
2. `docs/audit/experiments/p2g-unseen-v2-2026-12/unseen-v2-manifest.json`（哈希 + 签名 + 配比）；
3. `scripts/lib/p2g-frozen.mjs` 新常量与数量断言；
4. `npm test` 全绿（含新增的「新未见集 56 题 / 12 引用 / 哈希一致」断言）。

在以上完成前，**不得**用本套题跑任何真实模型，也不得把它写进 274 分母或正式验收报告。

## 10. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-15 | 起草 56 题（无答案），完成 node 自检与交叉查重，提交独立复核请求 |
