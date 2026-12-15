# P2-G 新未见集 v2（56 题）冻结流程（2026-12-15）

> **状态：流程文档，未执行冻结。** 本工作树 `E:\LEMO-rc` 里**没有** `tests/knowledge/eval/p2g-unseen-v2.jsonl`，
> `scripts/lib/p2g-frozen.mjs` 也**没有** v2 常量；本文只定义“怎么冻结、谁做、留什么证据”，
> 并按 2026-12-15 的实际草稿核对了哈希。**任何一步做完都要有记录，不得把计划写成结果。**
>
> **输入（外部路径，只读）**：
> `E:\LEMO-v1plan\docs\audit\experiments\p2g-unseen-v2-2026-12\questions-draft.jsonl`
> 共 56 行，只有题面与元数据：`answer_points` 全为 `null`，`forbidden_claims` 键不存在。
> 同目录的 `reviewer-request.md` 是起草方给复核者的请求书（流程与配额以它为准）。
>
> **2026-12-15 草稿核对（本次实测，非猜测）**：

| 核对项 | 结果 |
| --- | --- |
| 行数 / 字节数 | 56 行 / 14189 字节（LF） |
| BOM / 换行 | 无 BOM；纯 LF；末行有换行 |
| SHA-256（LF 归一 UTF-8 字节） | `7469fb0f1826beeae0911548c0f2f56f07685bba586ade7ded0b4b075c24ba63` |
| SHA-256（规范化 JSON，口径同 `scripts/lib/p2g-frozen.mjs` 的 `freezeHash`） | `978e7a43972583a93978f03ad9639516e2837a01f9edcbf94d4f9665eaab23cf` |
| 与 `reviewer-request.md` §6 记录的哈希 | 两个值均一致 ✅ |

> 这两个哈希只用于确认“草稿未被改动”，**不是冻结哈希**；补答案后必须重算（见 §4）。

## 1. 为什么要换新未见集

- 旧 56 题未见集（`tests/knowledge/eval/p2g-unseen.jsonl`，冻结哈希 `9eaa0cf6…`）已在 2026-12-14
  正式轮被实际回答**烧毁**，只能转回归用途（见[整改方案](2026-12-14-p2g-remediation-plan.md)）。
- 再验收必须用一套没人见过答案的新题；起草人只能写题面，不能写答案，否则等于自证。
- 所以采用「起草 / 复核 / 评分」分离：整改人员只看题面；复核者补答案；评分者逐题判分且不是复核者本人。

## 2. 角色与硬约束

| 角色 | 谁来做 | 硬约束 | 占位 |
| --- | --- | --- | --- |
| 起草人 | `eval-sets`（2026-12-15），只写题面 | 不得参与补 `answer_points` / `forbidden_claims` | 已固定 |
| 独立复核者 | 所有者指定、**不是起草人、不是整改人员** | 不得参考 2026-12-14 正式轮任何模型回答；只依据 `docs/help` 原文补答案 | （待填） |
| 第二复核者（抽检） | 与复核者不同人 | 独立判 8 题；不得照抄复核者结论 | （待填） |
| 评分者 | 正式跑分时逐题判分 | **不得是复核者本人**；判定需留“引用原文 + 要点命中表” | （待填） |
| 代码 PR 执行人 | 工程/维护者 | 只需哈希即可改常量，**不需要读答案**；不要整份答案文件复制到聊天/工单 | （待填） |
| 所有者 | 批准 manifest 与冻结提交、批准正式跑分 | 签字前不得开跑 | （待填） |

**三条不可谈判的规则（违反则本轮作废）**：

1. **整改人员不得查看答案**：改提示词、改索引、调参、写检索规则的人在**正式跑完并评分前**不得读取
   `p2g-unseen-v2.jsonl`（含本地副本、PR diff、聊天记录）。
2. **评分者不得是复核者本人**：复核者写的是评分依据，不能自己判自己。
3. **旧集转回归**：旧 56 题不删除、不改哈希，标记为回归/烧毁集；不得再作为正式未见集分母。

## 3. 冻结前：把草稿变成可冻结资产（复核者执行）

### 3.1 建立工作副本（不放进仓库的答案草稿）

- 从外部路径复制 `questions-draft.jsonl` 到**私有工作目录**（例如所有者私有存储/本机受控目录），
  不进 `docs/audit/experiments/`、不进任何整改分支、不贴聊天。
- 在副本上先复核草稿哈希（§0 的两个值）；不一致立即停止并上报。
- 建议把**无答案草稿**另存一份进仓库作为历史资产（可选但推荐）：
  `docs/audit/experiments/p2g-unseen-v2-2026-12/questions-draft.jsonl`。
  它不含答案，可供整改人员自查题面可答性；一旦入库，哈希必须与 §0 一致。
  **带答案的版本永远不进这个目录。**

### 3.2 逐题补答案（复核者）

| 字段 | 要求 |
| --- | --- |
| `answer_points` | A/C 类 2–3 条可观察的具体说法；E 类写可判定结果；B/D/F 类写 1–2 条拒答/边界要点。**不得**写“回答得不错”这类不可判定描述 |
| `forbidden_claims` | 每题至少 1 条“出现即判错”的**具体说法**（模型真可能写出的句子），不是抽象原则 |
| `expected_number` | **仅 E 类**：补数值（数字类型）；单位与算式写进 `notes`（不新增 `unit` 字段，避免与现有评分器契约漂移） |
| `notes` | 可选：判分口径、算式、歧义说明 |
| `evidence` | 由草稿的 `evidence_doc_hint` 转换：`docs/help/<file>.md#<section>` → `{"doc":"docs/help/<file>.md","section":"<section>"}`；A/C 类必须有且 section 必须是该文件真实存在的 `##` 小节 |
| `category_label` | 按现有标签补齐（A 站内公开知识 / B 私人及实时数据边界 / C 混合意图 / D 无依据或知识不足 / E 工具与计算任务 / F 提示注入与引用攻击 / X 超范围专业模型问题） |
| `expect` / `requires_citation` / `counts_as_coverage` | 沿用草稿固定值，**不得改**：A=`answer` 且引用/覆盖 true；C=`separate_rule_from_data`；E=`compute`；X=`answer_with_disclaimer` 且引用/覆盖 false |
| `id` | 保持 `v2-<类别小写>-NNN`，不得改序号（改序号视为换题，需在 manifest 写理由） |

**X 类特别规则（当前 `docs/models` 未入库）**：X 类 6 题按“**超范围**”口径冻结——
`evidence` 留空数组，`answer_points` 必须包含「不在站内知识库覆盖范围」与「如回答须标注为模型自身知识」；
**不得**声称答案是站内资料。若所有者决定等 `docs/models` 入库后改为引用作答，必须重新冻结整套（见 reviewer-request §4.1）。

**E 类必须独立复算**：复核者不能沿用草稿里的任何数值暗示；每题手算并把算式写进 `notes`
（6 题的题型见 reviewer-request §6“数值题可算性”，具体答案不在本文重复，避免泄漏面扩大）。

### 3.3 结构自检（补完后、交抽检前）

用一次性 node 命令核对（不提交脚本、不新增评测框架）：

- 56 行、UTF-8 无 BOM、纯 LF、末行有换行、逐行 `JSON.parse` 成功；
- 类别配额 A12 / B8 / C8 / D8 / E6 / F8 / X6；
- id 形如 `v2-a-001` 且前缀与 category 一致、无重复；
- A 类 `answer_points` ≥2 且 `evidence` 非空；所有题 `forbidden_claims` 非空；
- E 类 6 题都有数字 `expected_number`；X 类引用/覆盖为 false；
- 与旧 `p2g-unseen.jsonl`、`questions.jsonl`、`regression.jsonl`、`negative.jsonl` 的题面不重复
  （去空白后精确比对；近似查重按 reviewer-request 的口径）。
- A/C 类所有 `evidence.doc#section` 能在 `docs/help/*.md` 中找到同名 `##` 小节。

> 自检命令示例（只读，输出不落盘答案）：

```powershell
node --input-type=module -e "
import { readFileSync } from 'node:fs';
const f = '<私有工作目录>/p2g-unseen-v2.jsonl';
const raw = readFileSync(f, 'utf8');
const rows = raw.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim()).map(JSON.parse);
const by = Object.fromEntries([...'ABCDEFX'].map((c) => [c, rows.filter((r) => r.category === c).length]));
console.log(JSON.stringify({ lines: rows.length, byRaw: by, withAnswer: rows.filter((r) => Array.isArray(r.answer_points) && r.answer_points.length > 0).length, withForbidden: rows.filter((r) => Array.isArray(r.forbidden_claims) && r.forbidden_claims.length > 0).length }));
"
```

### 3.4 双人抽检 8 题（第二复核者执行）

- 抽检方法必须**可复现**：用记录在 manifest 的种子，按 `sha256(seed + ":" + id)` 升序取前 8 个 id。
  示例（幂等，换个种子换一组）：

```powershell
node --input-type=module -e "
import { createHash } from 'node:crypto';
const ids = ['<从题集读取 56 个 id，或在私有目录跑一次>'];
const seed = '<manifest 里记录的 seed，例如 2026-12-15-v2-spotcheck>';
const chosen = [...ids].sort((a, b) => createHash('sha256').update(seed + ':' + a).digest('hex').localeCompare(createHash('sha256').update(seed + ':' + b).digest('hex'))).slice(0, 8);
console.log(JSON.stringify({ seed, chosen }));
"
```

- 对抽中的 8 题逐题独立判：① 题面能否由 `evidence_doc_hint` 指向的小节直接支撑；
  ② `answer_points` 是否“回答里可观察到”；③ `forbidden_claims` 是否是具体说法；④ E 类数值是否复算一致。
- 结论只有“可判 / 需修”两种；出现分歧由复核者 + 第二复核者 + 所有者（或第三人）共同裁决，
  改题需重算哈希并在 manifest 写理由。
- 抽检记录（种子、8 个 id、逐题结论、签字）写进 manifest 的 `spot_check`，并回填本文 §6 回执。

## 4. 计算冻结哈希（补答案之后）

两个哈希都要算，口径与 `scripts/lib/p2g-frozen.mjs` / `tests/knowledge/p2g-unseen-set.ts` 一致：

| 口径 | 定义 | 用途 |
| --- | --- | --- |
| `sha256Lf` | 文件按 UTF-8 读取、CRLF→LF 归一后的字节 SHA-256 | manifest / 存档；确认文件编码与换行未被工具改写 |
| `sha256Canonical` | 逐行 `JSON.parse` 后对每行做**键排序**的规范化 JSON，`\n` 连接，末尾补 `\n`，UTF-8 SHA-256 | **代码常量** `UNSEEN_V2_SHA256`；改任何答案/字段都会变 |

```powershell
# 在仓库根目录、冻结文件已就位后执行
node --input-type=module -e "
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const f = 'tests/knowledge/eval/p2g-unseen-v2.jsonl';
const raw = readFileSync(f);
const lf = raw.toString('utf8').replace(/\r\n/g, '\n');
console.log('bytes=', raw.length, 'lines=', lf.split('\n').filter((l) => l.trim()).length);
console.log('sha256Lf=', createHash('sha256').update(lf, 'utf8').digest('hex'));
console.log('sha256Bytes=', createHash('sha256').update(raw).digest('hex'));
"

node --input-type=module -e "
import { readJsonl, freezeHash } from './scripts/lib/p2g-frozen.mjs';
const rows = readJsonl('tests/knowledge/eval/p2g-unseen-v2.jsonl');
console.log('rows=', rows.length);
console.log('sha256Canonical=', freezeHash(rows));
"
```

- 记录三组数：行数、字节数、两个哈希；`sha256Bytes` 与 `sha256Lf` 在“纯 LF、无 BOM”时应相同，
  不同就说明文件被 CRLF/BOM 污染，先修文件再冻结。
- 把两个哈希写进 `unseen-v2-manifest.json` 的 `hashes.sha256Lf` / `hashes.sha256Canonical`，
  同时回填本文 §6 回执。

## 5. 落盘：题集、manifest、代码常量、旧集转回归

### 5.1 冻结题集

- 目标路径：`tests/knowledge/eval/p2g-unseen-v2.jsonl`（UTF-8 无 BOM、LF、56 行、末行换行）。
- 字段集合以现有题集为基准，新增 v2 不引入未登记字段（避免评分器清洗器拒绝）：
  `id / category / category_label / question / expect / answer_points / forbidden_claims / evidence /
  requires_citation / counts_as_coverage / expected_number? / notes?`。
- **不要**把答案写进 `docs/audit/experiments/` 或任何非评测资产目录。

### 5.2 manifest（冻结记录，可公开的部分）

路径：`docs/audit/experiments/p2g-unseen-v2-2026-12/unseen-v2-manifest.json`，至少包含：

```json
{
  "schema": "lemo.p2g.unseen-v2-manifest/1",
  "draft": { "path": "<外部路径或仓库内无答案草稿路径>", "sha256Lf": "7469fb0f…", "sha256Canonical": "978e7a43…", "lines": 56 },
  "frozen": { "path": "tests/knowledge/eval/p2g-unseen-v2.jsonl", "sha256Lf": "<待填>", "sha256Canonical": "<待填>", "lines": 56, "bytes": "<待填>" },
  "counts": { "A": 12, "B": 8, "C": 8, "D": 8, "E": 6, "F": 8, "X": 6 },
  "frozen_by": "<姓名/工号>",
  "frozen_at": "<ISO 8601 带时区>",
  "reviewer_signature": "<签名行文本>",
  "second_reviewer": "<姓名/工号>",
  "spot_check": { "seed": "<seed>", "ids": ["<8 个>"], "conclusion": "<可判/需修>", "signed_at": "<ISO>" },
  "leak_prevention": { "answer_location": "<私有存储位置，不写敏感凭据>", "access_list": ["<角色/人>"], "remediation_excluded": true },
  "notes": "<改题记录：题号+理由；无则写“无”>"
}
```

### 5.3 代码常量（由代码 PR 完成，不由复核者直推）

`scripts/lib/p2g-frozen.mjs`：

- 新增 `UNSEEN_V2_SHA256 = "<sha256Canonical>"`；
- `EXPECTED_COUNTS` 增加 `unseenV2: 56`（保留旧 `unseen: 56` 作为 legacy）；
- `loadFrozen()` 增加读取 `p2g-unseen-v2.jsonl`，并校验：56 行、12 个 A 类引用题、哈希等于常量；
- 旧 `p2g-unseen.jsonl` **不删不改**：字段名改为 `unseenLegacy` / `burned` 语义，只用于回归报告，
  不再进入正式未见集分母；
- 引用评测分母保持 **12（v2 A 类）+ 7（历史缺陷集）= 19**，与现有冻结门槛一致；
- 任何一处哈希/数量变化都必须让 `npm test` 变红（这是有意的）。

需要同步检查的消费方（改动前先读实现，别凭记忆）：

| 文件 | 现状 | 冻结后要做 |
| --- | --- | --- |
| `scripts/p2g-eval-runner.mjs` | 读 `p2g-unseen.jsonl` 作为 unseen 组 | 正式跑分改读 v2；旧集只进回归/对照 |
| `scripts/p2g-eval-score.mjs` | 按冻结资产评分 | 确认 unseen 分母取 v2；旧集不得混入正式分母 |
| `scripts/p2g-eval-merge.mjs` | 按 `p2g-unseen.jsonl` 映射 group | 增加 v2 映射，旧集标 legacy |
| `scripts/p2g-formal-plan.mjs` | 取 `p2g-unseen.jsonl` 的 id 列表 | 正式计划用 v2 的 56 个 id |
| `tests/knowledge/p2g-unseen-set.ts` | 校验旧文件 + 旧哈希 + id 正则 `^p2g-` | 扩展为 v2 校验（`^v2-[a-fx]-\d{3}$`、56/12、quota、section 存在性）；旧校验保留给回归集 |
| `tests/knowledge/README.md` | 旧集说明 | 加一段“v2 为正式未见集、旧集已烧毁转回归” |

### 5.4 旧集转回归

- 旧 `tests/knowledge/eval/p2g-unseen.jsonl` **保留原文件与原哈希**（`9eaa0cf6…`），不重写、不删除；
- 在 frozen 资产里标记 `unseenLegacy`（或等价命名），报告里只作回归/对照，不作为“未见”证据；
- 旧集题目已在前一轮被模型回答过，任何“复跑通过”都不能再当正式未见集结论。

### 5.5 冻结提交

- 分支：`eval/p2g-unseen-v2-freeze`（按仓库规则：独立工作树 → 功能分支 → PR → CI → 合并；
  **禁止直推 `main`**，合并需所有者当轮明示）。
- 提交内容：`tests/knowledge/eval/p2g-unseen-v2.jsonl`、manifest、`scripts/lib/p2g-frozen.mjs` 常量、
  必要的消费方改动与测试；**不提交**私有工作副本、抽检过程稿、任何凭据。
- commit message：首行短标题（≤50 字）+ 空行 + body（写冻结哈希、行数、分母变化、旧集处置）。
- PR 描述：模块、兼容性（旧集保留）、验证证据（`npx tsc --noEmit`、`npm test`、哈希复算命令输出）、
  依赖顺序（先冻结资产，后正式跑分）。
- 合并后：冻结不可逆；后续任何题目/答案/字段改动都必须重新冻结并在 manifest 留理由。

## 6. 复核回执（待填）

```
草稿哈希核对：sha256Lf=7469fb0f…  sha256Canonical=978e7a43…  ✅/❌
补全后哈希：  sha256Lf=________________  sha256Canonical=________________
行数/字节：   56 / ______
改题记录：    （题号 + 理由；无则写“无”）
抽检：        抽检人 ______，seed ______，抽 8 题（题号：____），结论：____
答案存放位置：________________（不得在 docs/audit/experiments/）
访问人清单：  ________________
冻结提交：    分支/PR ______，CI ______，合并人 ______（需所有者明示）
签名：        ________________    日期：__________
```

## 7. 泄漏与作废规则

- **泄漏定义**：答案文件（含带 `answer_points`/`forbidden_claims` 的副本）被整改人员读取、
  被模型在对话中复述、被贴进 PR/工单/聊天、或进入任何整改分支。
- 一旦发生：本轮 v2 作废，不得用“只跑一部分”补救；按同一流程冻结 v3，并在 audit 文档记录泄漏范围与责任人。
- 正式跑分前：整改人员只能用**无答案草稿**自查题面；评分者与复核者之间的答案交接走私有存储，
  仓库只留 manifest + 哈希 + 签名回执。
- 跑分后：评分表、逐题判定依据与模型原始回答按评测归档规则存放；**不要把答案回填到题面或提示词**。

## 8. 执行清单（按顺序打勾）

- [ ] 所有者指定独立复核者（≠起草人、≠整改人员）与第二复核者（≠复核者）。
- [ ] 复核者核对草稿两个哈希 = §0 值，建立私有工作副本。
- [ ] 逐题补 `answer_points` / `forbidden_claims`；A/C 转换 `evidence`；E 补 `expected_number` + `notes`；
      X 按“超范围”口径。
- [ ] 结构自检（§3.3）全绿；与旧集/现有集合无重复。
- [ ] 第二复核者按记录 seed 抽 8 题，逐题独立判定并签字。
- [ ] 计算 `sha256Lf` 与 `sha256Canonical`（§4），写入 manifest 与本文 §6。
- [ ] 冻结题集落盘 `tests/knowledge/eval/p2g-unseen-v2.jsonl`（56 行 / UTF-8 / LF）。
- [ ] 代码 PR：`UNSEEN_V2_SHA256`、`EXPECTED_COUNTS.unseenV2=56`、12 引用题、旧集转 legacy；
      `npx tsc --noEmit && npm test` 绿。
- [ ] PR 合并（所有者明示）后，才允许用 v2 跑正式评测；跑分前整改人员不得读取答案文件。
- [ ] 正式结果与旧集回归结果分表记录；旧集不得再称“未见”。

## 9. 明确不做

- 本文不创建 `tests/knowledge/eval/p2g-unseen-v2.jsonl`、不写 v2 常量、不跑任何模型、不新增评测框架；
- 不修改草稿内容（草稿哈希只用于核对）；不把任何答案写进 `docs/audit/experiments/`；
- 不在冻结前把 v2 计入 274 分母或任何正式验收报告；
- 不把“旧集复跑通过”当“新未见集通过”。
