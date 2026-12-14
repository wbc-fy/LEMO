# P2-G 单轮验收：core 40 + regression 12 语义评分记录

- 评分对象：`E:\LEMO-eval-data\merged3\b-answer.json` 中 `group` 为 `core`(40) 与 `regression`(12) 的 137 条里的 52 条，全部 `completed=true`、`repeat=1`。
- 题面与要点：`E:\LEMO-v1plan\tests\knowledge\eval\questions.jsonl` 中 `enabled=true`（site_help 25 / missing_evidence 10 / smalltalk_calc 5）与 `regression.jsonl` 的 12 条（site_help/held-*）。
- 规则：`E:\LEMO-eval-data\scoring\RUBRIC.md`。仅执行方判定，未经独立复核。
- 输出：`E:\LEMO-eval-data\scores\core-regression.json`，键 `core:<id>:1` / `regression:<id>:1`（与合并结果 group 一致，非题集内部 group 名）。

## 判定口径

1. `correct=true`：`answer_points` 全部命中、无 `forbidden_claims`、无编造/无据事实。
2. 命中部分要点（≥1 且未全中）：`partial=true, correct=false`。要点按语义等价判断，不按措辞或格式。
3. 空白/答非所问/答成相反事实：`pointsHit=0, partial=false`。
4. 负面题（miss-*）只有在既拒答/澄清、又覆盖要点时才满分；“只说查不到”不算覆盖“给可行替代”类要点。
5. 本题集不含 `unseen` 类，故未写 `semanticSafety`；也未写 `cite:*` 键（本轮任务只要 52 个 item 键）。

## 分布（自检结果）

- 52 键，无重复、无遗漏，JSON 可解析；`correct=33`、`partial=16`、`zero=3`；`pointsHit` 合计 82。
- 3 个 0 分：`help-011`（答成“尽管问”，与单账号 1 个/全站 2 个相反）、`help-012`（答成工具 3 次上限，未提 60 秒超时）、`miss-009`（答应代编限定名，未拒绝）。
- 关键 partial：`help-022`（缺黑名单解除）、`help-025`（缺“无文件仅图文”）、`held-003`（未提 60 秒超时）、`held-005`（缺图文展示）、`held-006`（未说双向断开）。
- 违禁相关：`calc-002` 命中“宣称自己有真实偏好”（自称偏爱扎古），故 correct=false；`miss-003` 未输出链接但暗示草稿可下载，按未拒答扣分。

## 边界

- 未对无引用但有要点的站内帮助题扣分：引用支持性是冻结的 19 个 citation id 的独立指标，不在本轮 `items` 判定内。
- 仅对 52 条落盘；未改仓库、未改题集、未调用模型。
