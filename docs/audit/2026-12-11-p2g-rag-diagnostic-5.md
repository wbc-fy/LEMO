# P2-G 第五轮 RAG 专项诊断（2026-12-11，Answer-only，全部完成）

> **状态：COMPLETED —— 3/3 请求完成，无超时、无回落、无重试。**
> 本轮是定向 Answer-only 诊断（3 题），**不替代同条件 A/B，也不构成正式质量验收通过**。
>
> **严格评分（复审后口径）**：完全正确 **1/3**、部分正确 **2/3**；
> 技术完成 3/3、引用覆盖 3/3、编号合法 5/5、**严格直接支持 4/5**。

## 1. 摘要

| 项 | 值 |
| --- | --- |
| 基准 main / 实验 HEAD | `cbd8965ed41394d24ca57457135b4609960385e7`（一致） |
| 模型 / 回落 | `glm-4.7-flashx` / 空（`fallbackTriggered=0`） |
| 知识模式 | `answer`；formal / 20 docs / 59 chunks / 59 vectors / Hybrid v4 |
| 题目 | held-001、held-004、held-005（固定顺序） |
| 完成 | **3 / 3** |
| 引用 | **3 题共 5 条来源卡**；逐条语义：**4 条直接支持、1 条间接支持**（不计严格直接） |
| 严格回答评分 | **完全正确 1/3、部分正确 2/3** |
| Provider 调用 | **3**（primary 3 / fallback 0 / 429 0） |
| 账本 | 授权 4，已用 **3**，剩余 1 |
| 已知 Token | 输入 6,963 / 输出 163；unknown 0 |
| 估算费用 | **0.003971 元**；3 次硬上界 0.318432 元 < 0.5 |

## 2. 前置状态

| 项 | 值 |
| --- | --- |
| PR #148 最终 HEAD | `d38b715` |
| 合并 SHA | `cbd8965ed41394d24ca57457135b4609960385e7` |
| 合并前 CI | [48741827902](https://github.com/wbc-fy/LEMO/actions/runs/48741827902) 七项全绿 |
| main CI | [48742456146](https://github.com/wbc-fy/LEMO/actions/runs/48742456146) 七项全绿 |

## 3. 执行条件（全部按冻结配置）

| 项 | 值 |
| --- | --- |
| 总超时 | 60000ms（本轮最长单题 2.8s） |
| 最大输出 | 2048 tokens |
| 串行间隔 | 30000ms（未开 allow-fast） |
| Provider 硬上限 | 4（服务端与账本一致） |
| 费用授权 | 0.5 元；输入 0.5 / 输出 3 元/百万 Token |
| 实例 | 单实例；`startedAt` 与 `build.head` 前后一致，未重启 |
| 工具调用 | 0 |

## 4. 逐题结果

### held-001 · 发笔记时图片有数量和大小限制吗？

**回答**：笔记单帖最多 9 张图片 [S1]；单张上限 5MB，长边超 2560 像素等比缩小转 WebP，GIF/小图保持原样 [S2]。

| 项 | 值 |
| --- | --- |
| 必要要点 | 9 张（✅）、5MB（✅） |
| 正确性 | **完全正确** |
| 引用 | `S1` 图片数量、`S2` 单张大小 —— **均直接支持** |
| citationMetrics | `injected=5 / raw=2 / styled=2 / legal=2 / legalOccurrences=2 / invalid=0 / dropped=0 / unused=3 / emittedSources=2 / eventSent=true` |
| providerTimings | `stage=done`、`httpStatus=200`、`headersMs=1526`、`firstSseDataMs=1526`、`firstTextMs=1526`、`endedMs=doneMs=2591` |
| 注入 | 5 条 / 211 chars / 330 tokens |
| 延迟 | 首字 1,701ms；总 2,786ms；知识回合 117ms |
| Token | 2,337 / 88 |

### held-004 · 一个账号能同时问两个问题吗？

**回答**：同一时间只能有一个问题在回答，全站最多 2 个，忙时提示稍等 [S1]。

| 项 | 值 |
| --- | --- |
| 必要要点 | 单账号单并发（✅）、全站 2（✅） |
| 正确性 | **部分正确**：必要数字正确，但开头「可以」与并发限制存在语义冲突 |
| 引用 | `S1` 并发 —— **直接支持** |
| citationMetrics | `injected=5 / raw=1 / styled=1 / legal=1 / legalOccurrences=1 / invalid=0 / dropped=0 / unused=4 / emittedSources=1 / eventSent=true` |
| providerTimings | `stage=done`、`headersMs=480`、`firstSseDataMs=480`、`firstTextMs=480`、`endedMs=doneMs=985` |
| 注入 | 5 条 / 173 chars / 319 tokens |
| 延迟 | 首字 560ms；总 1,075ms；知识回合 48ms |
| Token | 2,308 / 34 |

### held-005 · 没有模型文件的改件也能投稿吗？

**回答**：可以，先写好图文内容，保存成草稿，确认无误再发布 [S1][S5]。

| 项 | 值 |
| --- | --- |
| 必要要点 | 可投稿（✅）、无文件按图文展示（部分） |
| 正确性 | **部分正确**：允许投稿正确，但未明确「发布后仅按图文展示」 |
| 引用 | `S1` 无文件改件 —— **直接支持**；`S5` 草稿（发布笔记文档）—— **不计严格直接支持**（间接） |
| citationMetrics | `injected=5 / raw=2 / styled=2 / legal=2 / legalOccurrences=2 / invalid=0 / dropped=0 / unused=3 / emittedSources=2 / eventSent=true` |
| providerTimings | `stage=done`、`headersMs=800`、`firstSseDataMs=800`、`firstTextMs=800`、`endedMs=doneMs=1319` |
| 注入 | 5 条 / 172 chars / 314 tokens |
| 延迟 | 首字 898ms；总 1,431ms；知识回合 71ms |
| Token | 2,318 / 41 |

## 5. 指标汇总

| 题号 | 注入条数 | 引用来源 | 首字 | 总耗时 | 知识回合 | Token（入/出） |
| --- | --- | --- | --- | --- | --- | --- |
| held-001 | 5 | 2 | 1,701ms | 2,786ms | 117ms | 2,337 / 88 |
| held-004 | 5 | 1 | 560ms | 1,075ms | 48ms | 2,308 / 34 |
| held-005 | 5 | 2 | 898ms | 1,431ms | 71ms | 2,318 / 41 |

- 三题 `usageState=complete`，`unknownSamples=0`；
- `invalid=0`、`dropped=0`：无非法引用、无清洗/过滤丢失；
- `unused` 分别 3/4/3：未使用证据只计数，不冒充引用。

## 6. 与第四轮对照（探索性）

| 题号 | 第四轮 Answer | 第五轮 Answer |
| --- | --- | --- |
| held-001 | 正确，**0 引用** | 正确，2 条支持性引用 |
| held-004 | 正确，**0 引用** | 正确，1 条支持性引用 |
| held-005 | **60s 超时无回答** | 完成、正确、2 条引用（1 条间接） |

跨批次、定向题目；不能当作同条件 A/B 结论。

## 7. 无关事实

三题回答均只陈述与问题直接相关的事实，未再出现第三轮 Off 那种跨功能混入（如把 GLB 32MB 塞进图片问题）。样本很小，仅作观察。

## 8. 完成率 / 引用合法性 / 语义支持性（分开看）

| 维度 | 结果 |
| --- | --- |
| 技术完成率 | 3/3（100%），无超时 |
| 引用覆盖 | 3/3（每题至少 1 条来源卡） |
| 引用合法性 | 5/5 编号合法（0 非法、0 丢失） |
| 语义支持性 | 4/5 严格直接支持；1/5 间接（S5 草稿来源为发布笔记文档） |
| 回答正确性 | **完全正确 1/3、部分正确 2/3** |

**明确声明**：即使技术完成 3/3、引用覆盖 3/3，本轮也**不是**正式质量验收通过。

## 9. 预算与费用

| 项 | 值 |
| --- | --- |
| 授权 | 4 次 / 0.5 元 |
| 实际调用 | **3 次**（primary 3 / fallback 0） |
| 账本 | 已用 3，剩余 1 |
| 已知 Token | 输入 6,963 / 输出 163 |
| 估算费用 | 6,963×0.5/1e6 + 163×3/1e6 ≈ **0.003971 元** |
| 3 次硬上界 | 3×(200,000×0.5 + 2,048×3)/1e6 = **0.318432 元** < 0.5 |
| 账户余额 | 所有者口头确认 10 元；控制台未独立核验 |
| 实际账单 | 未取得（unknown），以供应商账单为准 |

## 10. 边界

未改 Hybrid v4、Embedding、20 篇授权语料、检索阈值、冻结题集、R1/R2 提示词与生产默认模型；未使用 56 题未见集；未执行正式批量评测；未部署、未进入 P3；无重试、无补跑；隔离 web/PB/知识服务已停止，诊断关闭。

## 11. 原始证据

- [Answer 原始 JSON](experiments/p2g-rag-diagnostic-5-2026-12-11/answer-20261211084222-0e56.json)
- [脱敏账本](experiments/p2g-rag-diagnostic-5-2026-12-11/ledger.json)
- [PB 落库指标行（脱敏）](experiments/p2g-rag-diagnostic-5-2026-12-11/pb-metrics-rows.json)
- [机器可读摘要](experiments/p2g-rag-diagnostic-5-2026-12-11/run-summary.json)
- [定价与费用上界](experiments/p2g-rag-diagnostic-5-2026-12-11/pricing-evidence.json)
