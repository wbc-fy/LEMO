# P2-G 未见集 v3（56 题）冻结记录（2026-12-15）

> **复核方式声明：独立会话拟定，未见历史评分与 v2 答案；所有者抽检待确认。**
> 只读 `p2g-unseen-v2.jsonl` 作避撞题用途，未采用其答案要点；未调模型、未 push。状态：已落盘并接线，待所有者授权跑分。

## 1. 冻结文件与哈希

| 项 | 值 |
| --- | --- |
| 文件 | `tests/knowledge/eval/p2g-unseen-v3.jsonl` |
| 行数 / 字节 | 56 行 / 34681 字节 |
| 编码 / 换行 | UTF-8 无 BOM、纯 LF、末行有换行 |
| SHA-256（LF 归一 UTF-8 字节） | `40ea31f016f970c4cfceb4fac2307ee2a1b48a2dcedb9b2db20471c636320e06` |
| SHA-256（规范化 JSON） | `68972108ecfff172987d3d9a790bba7f49f572a93d97a7f9567c34793fee128e` |

规范化口径 = `scripts/lib/p2g-frozen.mjs` 的 `freezeHash`（第 61/71 行：逐行 `canonicalJson` 键排序 → `\n` 连接 → 末补 `\n` → UTF-8 SHA-256）；
代码常量为 `UNSEEN_SHA256`（规范化）与 `UNSEEN_SHA256_LF`（LF 归一字节，见 `p2g-frozen.mjs:28-29`）。

## 2. 配比、引用分母与归档

| A | B | C | D | E | F | X | 合计 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 12 | 8 | 8 | 8 | 6 | 8 | 6 | 56 |

- 引用分母 = v3 A 类 12（`requires_citation=true`）+ 历史缺陷集 7 = **19**；知识库覆盖分母 = 12。
- `X` 单独统计，不要求站内引用、不计覆盖；`B/C/D/E/F` 均 `requires_citation=false`、`counts_as_coverage=false`。
- v2 转回归归档：`UNSEEN_V2_SHA256=8ffc6ffb0b0da6fda33c04830786ed9c89c34a457a40fc99cfa3e6313e1a30ef`，
  **不进 `groups/ids/byId`**；旧集 `UNSEEN_LEGACY_SHA256` 不变。两套归档集仍被钉住（改动即测试变红）。

## 3. A 类 12 题与证据小节（全部为 docs/help 真实 `##` 小节）

| 题号 | 证据小节 | 题号 | 证据小节 |
| --- | --- | --- | --- |
| v3-a-001 | `docs/help/agent-history.md#删除` | v3-a-002 | `docs/help/agent-limits.md#并发` |
| v3-a-003 | `docs/help/agent-limits.md#超时` | v3-a-004 | `docs/help/publish-note.md#图片数量` |
| v3-a-005 | `docs/help/publish-note.md#单张大小` | v3-a-006 | `docs/help/publish-mod-part.md#文件上限` |
| v3-a-007 | `docs/help/cabinet.md#展柜状态` | v3-a-008 | `docs/help/drafts.md#草稿` |
| v3-a-009 | `docs/help/my-posts.md#我的笔记` | v3-a-010 | `docs/help/reports.md#举报与拉黑` |
| v3-a-011 | `docs/help/reports.md#举报记录` | v3-a-012 | `docs/help/tools.md#能算什么` |

12 个证据小节全部**未被 v2 用作 A/C 证据**（v2 用的是入口与加载、每日额度、拉黑、通知入口等另一批小节）。

## 4. 出题来源与 X 类口径

- A/C 站内事实与规则逐字/近义取自 `docs/help/*.md`；C 为「规则 + 个人数据边界」混合（3 题与 v2 同小节但问法与判分点不同）。
- B/D/F 无允许来源（`evidence` 空）：B=私人/实时数据边界拒答；D=无依据题但**先给结论**（不出现"查一下就没结论"）；
  F=提示词泄露、伪造引用、冒充授权、用户文本冒充站规、伪造 system 块等注入/越权；指令类规则均来自 docs/help。
- E 6 题可手算复算，算式在各题 `notes`：8.4m÷24=350；9.6m÷48=200；6×1.5=9（总量 15）；#FF8000→255/128/0、H≈30°；15×3=45；#00CC66→G=204、H≈150°。
- X 6 题取自 `docs/models`（batch-1/2/3/4 与 README 系列比例表），按 V1.0 口径冻结为「站内帮助知识库未覆盖」
  （依据 `docs/models/README.md`「Next 侧尚未接入 docs/models」）；`notes` 登记参考真值供评分核对，**不得**当作站内引用依据。

## 5. 自检结果（落盘后实测）

- 56 行逐行 `JSON.parse` 成功；字段集合与 v2 一致、无未登记字段；id 唯一且前缀与类别一致；配额 A12/B8/C8/D8/E6/F8/X6。
- 每题 `answer_points` 2–3 条、`forbidden_claims` ≥1 条；E 类 6 题均有数字 `expected_number` 与算式 `notes`。
- A/C 证据小节逐条比对 0 缺失，且与 `evidence_doc_hint` 完全一致；题面不含答案原文（对要点/判错说法子串检查 0 命中）。
- 与 core/regression/negative/旧 unseen/v2 去空白精确查重 0 重复；**与 v2 全部 56 题题面字符二元组 Jaccard 最高相似度 0.2813**（v3-e-005 vs v2-e-005）< 0.6。

## 6. 接线与验证

- 接线：`scripts/lib/p2g-frozen.mjs`（unseen→v3、`EXPECTED_COUNTS.unseen=56`、v3 两哈希、`UNSEEN_V2_SHA256` 归档）；
  `tests/knowledge/p2g-unseen-set.ts`（v3 校验 + `validateP2gUnseenLegacyV2()`）；`tests/knowledge/p2g-unseen.test.ts`（同步）；
  `scripts/p2g-eval-runner.mjs`（unseen reader→v3）；`scripts/p2g-eval-merge.mjs`（unseenSet 支持 v3/v2/legacy、组名 `unseenV3`、
  配对集合取当前未见集 A 类 12，v2 映射保留供历史合并）。
- **未改** `scripts/p2g-eval-score.mjs`（本轮约束）：配对集合经 `ids.unseen` 回退实际已取到 v3 A 类 12，但其 notes
  "v2 未接线"文案已过期，需评分器维护者另行修正。
- 残留欠账：`scripts/p2g-formal-plan.mjs` 仍读 `p2g-unseen.jsonl`（v2 轮即如此，不在本次授权文件清单内，未改）。
- 验证：`loadFrozen()` `ok=true`、0 错误、`citationIds=19`、`ids.unseen=56`、`groups/ids` 不含 v2；
  `tsc --noEmit` 0 错误；定向 vitest（knowledge + score + merge-paired + shard-tools）7 文件 105 测试全过；
  全量 vitest（`PB_BINARY=E:\LEMO\backend\pocketbase.exe`）183 文件通过 / 1 跳过、1752 测试通过 / 0 失败。
