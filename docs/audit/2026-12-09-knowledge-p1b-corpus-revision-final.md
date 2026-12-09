# P1-B 正式语料修订与复核请求（2026-12-09，第二轮）

> 依据上轮复审：对 `publish-mod-part`、`mod-part-preview`、`favorites`、`agent-entry` 四篇做
> **最小事实性修订**；另按复审补充要求处理 `agent-limits`（标明默认配置）与 `feedback`
> （不承诺送达能力）。**未修改 `services/knowledge/corpus/authorizations.json`**，
> 正式基线仍 N/A，等待所有者按逐篇清单授权。

## 1. 修订清单与新旧哈希

| 文档 | 旧 SHA-256（前 12 位） | 新 SHA-256（前 12 位） | 改动 |
| --- | --- | --- | --- |
| `publish-mod-part.md` | `5c311c74768f` | `722826a54017` | "按图文方案展示，详情页不挂 3D 画布" → "按图文内容展示，不要求下载模型" |
| `mod-part-preview.md` | `5747464b9890` | `0f789a160629` | "只展示图文方案，不会挂 3D 画布" → "只展示图文内容，不提供 3D 预览" |
| `favorites.md` | `10bdc7cb4145` | `0c73abc57eb6` | "收藏偏长期整理，喜欢偏即时标记" 后补"（产品说明，不是功能保证）" |
| `agent-entry.md` | `39c209a2534` | `81c835f451c0` | "当前以实际回答为准" → 明确"是否具备以站内实际回答为准（能力变化时本段需复核）" |
| `agent-limits.md` | `082c4436c5d4` | `1a59246aaab1` | 顶部加"以下数字是站内默认配置；运营可能按负载调整"；每日额度句补"（默认配置）" |
| `feedback.md` | `443fe6784eac` | `868afd5dee8d` | 增补"留言是否被处理、何时被看到不作承诺"，不再隐含送达保证 |

完整 20 篇当前哈希见 §3。

## 2. 改动理由（逐条对照代码/规划，不引入新承诺）

| 文档 | 原表述的问题 | 修订依据 |
| --- | --- | --- |
| `publish-mod-part` | "按图文方案展示" 是 V3-NEXT 的**规划口径**，代码只保证"无文件也可发布/存草稿" | `docs/planning/V3-NEXT.md` §3（`glbKey` 可为空）；`src/app/publish/mod-part/page.tsx` |
| `mod-part-preview` | "不会挂 3D 画布" 是实现细节，未逐行核验 | 改为能力表述"不提供 3D 预览"，与详情页分支一致 |
| `favorites` | "偏长期/偏即时" 是产品措辞，不是功能保证 | 代码只保证两个独立列表（`/me/favorites`、`/me/likes`） |
| `agent-entry` | "站内资料查询属于后续能力" 会随 Agent 演进过期 | 加"能力变化时本段需复核"，避免歧义 |
| `agent-limits` | 数字是**默认配置**，可能被 env 覆盖（`LEMO_AI_DAILY_LIMIT` 等） | `backend/pb_hooks/agent.pb.js`、`src/app/api/agent/chat/route.ts` |
| `feedback` | 原文未说明处理时效，读者可能理解为承诺送达 | `src/app/help/page.tsx` FEEDBACK 仅列入口，无工单系统 |

## 3. 当前 20 篇哈希（修订后，待批准）

| 文档 | SHA-256 |
| --- | --- |
| `agent-entry.md` | `81c835f451c03bcf7f556295f150f3171998b1e57d069b31f0a85170b4b4822f` |
| `agent-history.md` | `0a50539afc8fa9c4903eacf149dd8e6f3b3d99a8b890713c9b946eaf32b57188` |
| `agent-limits.md` | `1a59246aaab1b28abf0bc8fbf1655b8f5c074aa335ed23ab223e46126660cec2` |
| `build.md` | `806753ec466ba480c853877269b9b680ed16ecb4b394dccb4d4d085de012da60` |
| `cabinet.md` | `aaead19f97071f01dbe494733c1978466d9c9879d82bbcbf21200ebcfb07caf2` |
| `drafts.md` | `6c59fb4bcdc69a868d60c387f527133dfb9c39d35fc797d41afdf7bfdf733aa5` |
| `favorites.md` | `0c73abc57eb68b8aee1b0e60baa10bdc41590ae545e0c60516192acabdac5108` |
| `feedback.md` | `868afd5dee8de47cbace7929210b68d64ec6498e5789a921ee9c6fdbb532bf26` |
| `filing.md` | `1d964116ebb0c6ad51eda92d4139f58892a792f3d7bc6322cf84cbcaff3bf49e` |
| `follows.md` | `20011763a63fcc5ef5dcfde985b0071b9b2aeeb76d7118048a10353a480fa755` |
| `messages.md` | `d691e7dfe3a671ab207a1c4ab401188b396946529b4c9fc36fa0c86bafa71fda` |
| `mod-part-preview.md` | `0f789a16062990d1289730dc82c8e1a58d58eb4296c4fd4538a97b5b45b2dcad` |
| `my-posts.md` | `96d1adee724b2649ac579f5d286e65c6e500cdc8a9c19c2158a449e846eee4b2` |
| `notifications.md` | `0ec0b315ca7efca827642af63d3790c5c50889d1e25982335b34c78b62c4e366` |
| `profile.md` | `0f3fa6786a1034a4f9cfd6e0b668d6c60e521dc406866dccd92a5232c581b7b2` |
| `publish-mod-part.md` | `722826a540177173e35c2b71f83963ef4f006478936de022ddef2f0bf27005a3` |
| `publish-note.md` | `0733fc1b40cc14372094edd8fa6e9fecdbd246451f6dad610406dec9cf87fffa` |
| `reports.md` | `43023ca56fac86aea904d69f5bb17917ededd0a9e4cafee5897ef0ae0e85a7e3` |
| `search.md` | `c033938a28e0d746bcb922d2b9827d58b46262d4e16e91c9f51413ca29a17e12` |
| `tools.md` | `d4cf2411cddab54102b296d2a90b2166752faded140b6c780d3916b956cad19d` |


### 3.1 agent-limits.md 哈希修订记录（追加，不覆盖历史）

| 版本 | 完整 SHA-256 | 状态 |
| --- | --- | --- |
| 原记录（标题带"（默认配置）"后缀，CRLF） | `1a59246aaab1b28abf0bc8fbf1655b8f5c074aa335ed23ab223e46126660cec2` | 保留为历史依据，**不再使用** |
| 同内容 LF 形式 | `e15f0575217eda5043ea4c06ffb37029e0afd3a32e3ecc93237be51299edfa1b` | 未使用 |
| **所有者确认并采用** | **`a1b761fc0e62549b8c002cb6950221e7b95df97150f37dcf47604a93dba193f5`** | 正式授权清单使用 |
| 同内容 LF 形式（= git blob） | `073c7e0ef428b294f50d42edf09afc9b132eaf89314790562ba3e5a4fd268d7b` | 跨平台核对参考 |

**中间态残留原因**：上表 §3 的哈希在"标题带（默认配置）后缀"的中间版本上计算；
随后为恢复 keyword 召回把三个 H2 标题改回无后缀，**但没有同步更新本节哈希**，
导致授权清单与实际文件不一致。所有者 2026-12-09 确认采用当前版本（标题无后缀），
差异仅三行标题，正文与"默认配置"说明完全一致。
流程教训：文档改动后必须**同一步**重算并写入报告，不能先写报告再改文件。

## 4. 评测集联动（必须一起批准）

文档改动会让 `regression.jsonl` 里 `held-005` 的证据锚点失效（原文"没有模型文件的改件按图文方案展示"），
已同步为"没有模型文件的改件按图文内容展示"。校验脚本确认：

```
checked questions.jsonl  missing 0
checked regression.jsonl missing 0
```

**没有改动任何题目、正确答案或评分标准**，只更新了因文档措辞修订而失效的锚点文本。

## 5. 修订对检索成绩的影响（diagnostic，非正式基线）

同一天同一机器、20 篇修订后语料、BGE-small，59 切片：

| 引擎 | core Evidence Recall@5 | regression | 负例 pass | 负例 safe |
| --- | --- | --- | --- | --- |
| keyword | 76.0% | 91.7% | 15/20 | 20/20 |
| vector | **92.0%** | 91.7% | 17/20 | 20/20 |
| hybrid | **92.0%** | 91.7% | 17/20 | 20/20 |

与修订前（92%）持平；keyword 从 80% 降到 76% 是 `agent-limits` 小标题措辞变化导致的两题关键词未命中，
不影响 vector/hybrid。**这些是 diagnostic 数字，不是正式基线。**

## 6. 请所有者确认

1. 是否批准 §3 的 20 个哈希作为正式语料版本（逐篇批准或整批批准均可，需明确列出批准清单）。
2. `agent-limits` / `feedback` 两篇的补充修订是否接受（属于复审要求的"标明默认配置/不承诺送达"）。
3. 批准后我方将按清单写入 `corpus/authorizations.json`（approver/approved_at/version=2026-12-09.1），
   在隔离目录建 formal 库并重跑三引擎，提交正式验收报告。

## 7. 声明

- 本轮**没有**修改 `corpus/authorizations.json`。
- 本轮**没有**创建或被给予 unseen 题集。
- 修订只触及措辞与默认值标注，未新增功能承诺，未引用未上线能力。
