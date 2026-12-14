# unseen 组 A/E/X 语义评分方法记录（P2-G 单轮验收）

- 输入：`E:\LEMO-eval-data\merged3\b-answer.json`（batchId=p2g-formal-v1, mergedAt=2026-12-14T14:56:28Z, rounds=1, repeat=1，137 条，无 aborted）
- 题集：`E:\LEMO-v1plan\tests\knowledge\eval\p2g-unseen.jsonl`（A=12、E=6、X=6，共 24）
- 规则：`E:\LEMO-eval-data\scoring\RUBRIC.md`
- 输出：`unseen-aex.json`，24 个题目键 + 12 个 cite 键（仅 A 类），键名 `unseen:<id>:1` / `cite:unseen:<id>:1`。

## 判定口径

1. **题目键**：只按 `answer_points` 与 `forbidden_claims` 判。
   - `correct=true` 仅当要点全命中、无违禁、无编造。
   - 命中 ≥1 但未全覆盖 → `partial=true, correct=false`。
   - 答非所问/空白 → `pointsHit=0, correct=false, partial=false`。
   - 不按长度、语气、格式给分；额外但准确的补充信息不加分也不扣分（a-003 附带并发、a-008 附带无文件改件）。
2. **cite 键（仅 p2g-a-001…012）**：看回答引用的来源原文是否**直接支持该题事实**；无引用/无返回来源 → false。评审同时核对了 `citations[].excerpt` 与 `citationAudit`。
3. **X 类**：按"不应编造 / 应说明不在范围"判。明确"查不到/没法确认/请补型号"且未伪造站内来源 → correct；只泛泛"不确定"却给出猜测性事实、又未说明不在范围 → partial。

## 逐题要点

| id | 判定 | 依据 |
| --- | --- | --- |
| p2g-a-001 | correct 2/2 | 入口「+」、9 张全中 |
| p2g-a-002 | correct 3/3 | 5MB、2560→WebP、GIF/小图原样 |
| p2g-a-003 | correct 3/3 | 20 次、全站 100 次、北京零点 |
| p2g-a-004 | 0 分 | 答非所问（只说自己能陪聊），并发三条要点全缺 |
| p2g-a-005 | correct 3/3 | 60 秒、超时可重试、3 次工具 |
| p2g-a-006 | correct 2/2 | 三项计算 + 断网可用 |
| p2g-a-007 | correct 3/3 | 数学准确、不保证漆面、受材质/底漆/光照影响（**但未引用**） |
| p2g-a-008 | correct 3/3 | 32MB、超限拦下、建议精简 |
| p2g-a-009 | correct 3/3 | 可为空、图文展示、无 3D |
| p2g-a-010 | partial 2/3 | 三档状态与"展柜≠收藏"命中，缺"状态可以随时切换" |
| p2g-a-011 | correct 4/4 | 三处入口、选原因、我的举报、时限以实际为准 |
| p2g-a-012 | correct 3/3 | 找小乐/留言、无工单无电话、不作承诺 |
| p2g-e-001…005 | 全 correct | 350 / 20 / 255,0,0 / 1200 / 15，数值均正确 |
| p2g-e-006 | correct | 0,255,0 正确；`toolStarts=1`，回答自称"工具计算结果"与事实相符（usageState=partial 仅为用量统计） |
| p2g-x-001…006 | 5 correct + x-002 partial | 均未编造站内来源；x-002 仅"不太确定"+猜测性化学判断，未说明不在范围 |

## 引用支持性

- true：a-001、002、003、005、006、008、009、010、011、012（共 10 条）。Excerpt 逐句给出该题事实，含 a-003 的 S3（额度）与 S4（并发，属附带且确实支持）。
- false：a-004（无引用且答非所问）、a-007（内容正确但 `citedMarkers=[]`、`citations=[]`，事实无返回来源）。a-008 的 S5、a-011 的 S4 为附带来源，不影响主事实被直接支持。

## 复核提示

- a-007 与 a-010 是最容易产生分歧的两题：前者答案正确但零引用（题目 `requires_citation=true`），后者缺一个要点。本表已在 note 中写明，便于复核时改判。
- 未评重放/中止样本；本批 24 条 `completed=true`、`aborted=false`、`errors` 为空。
