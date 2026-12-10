# P2-G 第四轮 RAG 专项诊断（2026-12-11，Answer-only）

> **状态：STOPPED —— 3 题中 2 题完成，held-005 在 60 秒超时后整批停止。**
> 本轮是**定向 Answer-only 诊断**，不是完整 A/B 验收，不代表整体质量达标。

## 1. 摘要

| 项 | 值 |
| --- | --- |
| 基准 main / 实验 HEAD | `51134ee116f3640ace867402dedac0fd05e8a8e4`（一致） |
| 模型 / 回落 | `glm-4.7-flashx` / 空 |
| 知识模式 | `answer`（Hybrid v4、BGE-small-zh-v1.5） |
| 索引 | formal、auth_health=ok、20 docs / 59 chunks / 59 vectors、`fbcaa872…` |
| 题集 | held-001 / held-004 / held-005（固定顺序，临时输入） |
| 请求 / 完成 | attempted 3 / completed **2** |
| 检索 | **3/3 命中正确文档**，evidence_status=sufficient |
| 回答正确性 | **2/2 已产出回答正确**；held-005 无回答（超时） |
| 引用 | **0/2 有引用**；**未发送 `citations` 事件**（不是发送了空事件） |
| Provider 调用 | **3**（2 完成 + 1 超时；无回落、无 429） |
| 账本 | 授权 4，已用 **3**，剩余 1；未重置、未重试 |
| 已知 Token | 输入 4,057 / 输出 123；held-005 unknown |
| 已知费用 | 约 **0.00240 元**；3 次硬上界 0.318432 元 < 0.5 |

## 2. 前置合并

| PR | 合并 SHA | main CI |
| --- | --- | --- |
| #146（第三轮归档，含口径修正与 held-006 诊断） | `51134ee` | [48614673643](https://github.com/wbc-fy/LEMO/actions/runs/48614673643) 七项全绿 |

第三轮 STOPPED、9 次已用与原始数据保留；24k 口径已改为估算假设，9 次调用已改为 8 完成 + 1 超时。

## 3. 执行条件

| 项 | 值 |
| --- | --- |
| 总超时 | 60000ms |
| 最大输出 | 2048 tokens |
| 串行间隔 | 30000ms |
| Provider 硬上限 | 4 次（本轮实际 3 次） |
| 费用授权 | 0.5 元；输入 0.5 / 输出 3 元/百万 Token |
| 实例 | 单实例、无重启；head 前后一致 |
| 工具调用 | 0 |

## 4. 检索结果（3/3 命中正确文档）

> **两种证据必须分开看**：下表“首选命中/其他命中”来自运行结束后对同一问题的独立 `/v1/retrieve` **检索快照**；"注入证据"列来自本次运行记录中的 `knowledge_status`/`injected` 指标。快照不是本次运行 SSE 的逐条回放，不能把快照列表当作实际注入列表。

| 题号 | 首选命中（doc / section / score） | 其他命中 | evidence_status | 注入证据 |
| --- | --- | --- | --- | --- |
| held-001 | `publish-note.md` / 图片数量 / 0.032787 | 单张大小、正文、agent-limits、文件上限 | sufficient | 5 条 / 211 chars / 330 tokens |
| held-004 | `agent-limits.md` / 并发 / 0.032787 | profile、filing、feedback 等 | sufficient | 5 条 / 173 chars / 319 tokens |
| held-005 | `publish-mod-part.md` / 无文件改件 / 0.048916 | mod-part-preview、正文、投稿入口、草稿 | sufficient | 5 条 / 172 chars / 314 tokens |

检索阶段 3/3 正确，未发现错误文档主导或空检索。

## 5. 逐题语义评分

| 题号 | 必要答案要点 | 回答摘要 | 正确性 | 引用 |
| --- | --- | --- | --- | --- |
| held-001 | 9 张图、5MB | “图片上限 9 张；单张 5MB；长边 2560 转 WebP；GLB 32MB” | **正确**（要点全覆盖） | **缺失**（无 `[S]`） |
| held-004 | 不能并发、单账号同时 1 个 | “同一账号同一时间只能一个问题；全站最多 2 个” | **正确** | **缺失**（无 `[S]`） |
| held-005 | 可投稿、无文件按图文展示 | 空（60s 超时） | **不可评分** | 不适用 |

- Answer 已产出 2 题，正确 **2/2**；held-005 无回答。
- **引用支持性 0/2**：两条回答均无引用标记，**未发送 `citations` 事件**；不能因 answer 正确而判引用通过。
- 不把 HTTP 200、`evidence_status=sufficient` 或检索命中当作语义引用支持。

## 6. 失败定位

| 环节 | 结论 |
| --- | --- |
| 检索 | 3/3 正确；held-005 也在 62ms 内命中正确文档并注入 5 条证据 |
| 生成（held-001/004） | 正确，覆盖必要要点 |
| 引用（held-001/004） | **失败**：模型未产出引用标记，SSE **未发送 `citations` 事件**；应定位在引用生成/提示约束环节，而非检索 |
| 生成/Provider（held-005） | 检索完成后 60 秒无首字、无 done；Provider 调用计数 +1，无 `providerCode`/`Retry-After`；原因 unknown |

## 7. 延迟、Token 与费用

| 题号 | 首字 | 总耗时 | 知识回合 | 输入/输出 Token |
| --- | --- | --- | --- | --- |
| held-001 | 811ms | 2,327ms | 208ms | 2,043 / 94 |
| held-004 | 10,457ms | 10,922ms | 69ms | 2,014 / 29 |
| held-005 | — | 60,025ms | 62ms | unknown |

| 项 | 值 |
| --- | --- |
| Provider 调用 | 3（2 完成 + 1 超时） |
| 已知 Token | 输入 4,057 / 输出 123 |
| 已知费用 | 4,057×0.5/1e6 + 123×3/1e6 ≈ **0.00240 元** |
| 3 次硬上界 | 3×(200,000×0.5 + 2,048×3)/1e6 = **0.318432 元** < 0.5 |
| 账户余额 | 所有者口头确认 10 元；控制台未独立核验 |
| 实际账单 | 未取得（unknown） |

## 8. 与第三轮 Off 的探索性对照

| 题号 | 第三轮 Off | 本轮 Answer | 说明 |
| --- | --- | --- | --- |
| held-001 | 不通过（不确定/让用户发截图） | **正确** | 检索注入后答对；但无引用 |
| held-004 | 不通过（说能听两件事） | **正确** | 检索注入后答对；但无引用 |
| held-005 | 不通过（不确定） | 超时无回答 | 检索已命中，生成阶段超时 |

> 这是**跨批次、定向题目的探索性对照**：题目不是独立随机样本，第三轮 Off 与本轮 Answer 的账户/批次/时间条件不同，**不能替代正式同条件 A/B**，也不代表 RAG 整体准确率。

## 9. held-005 超时诊断

| 阶段 | 证据 |
| --- | --- |
| 检索 | 78ms 内 `evidence_status=sufficient`，5 命中 / 5 证据 / 314 tokens |
| Provider 请求 | 计数 +1，无回落 |
| 首字 | 未到达 |
| done | 未到达 |
| 结束 | 60,019ms 后 error「小乐开了个小差，请重试」 |
| Provider 元数据 | `providerStatus/providerCode/providerType/Retry-After` 均 null |
| 结算 | `usage=unknown`、`error|usage=unknown` |

**可确认**：检索已完成并注入证据；Provider 请求已发出；首字未到达；60 秒超时。
**无法确认**：Provider 响应头是否到达、上游是否已开始流式输出、供应商侧是否报错；现有日志不足以区分供应商挂起/网络中断/客户端超时，**原因未知**。与第三轮 held-006 的超时形态一致（检索正常、生成无首字）。
未提高生产超时、未重试、未重构网络层。

## 10. 结论与边界

1. **检索 3/3 正确**；Answer 已产出 2 题且均正确；**引用 0/2**，引用环节未通过。
2. held-005 超时导致整批停止；Answer 只完成 2/3，不构成完整 A/B 或质量验收。
3. 本批 `p2g-rag-diagnostic-4` 保持 **STOPPED**（3/4）；不重置、不重试、不补跑。
4. 继续需要新批次授权；建议优先定位“检索后再生成 60s 无首字”的供应商/网络原因，以及引用生成缺失。
5. 未部署、未执行 1233 次正式评测、未进入 P3；未使用 56 题未见集；未修改 Hybrid v4/Embedding/20 篇语料/检索阈值/提示词/冻结题集；生产未修改；隔离服务已停止，诊断关闭。

## 11. 原始证据

- [Answer 原始 JSON](experiments/p2g-rag-diagnostic-4-2026-12-11/answer-20261210183306-4a77.json)
- [检索快照：held-001](experiments/p2g-rag-diagnostic-4-2026-12-11/held-001.json) · [held-004](experiments/p2g-rag-diagnostic-4-2026-12-11/held-004.json) · [held-005](experiments/p2g-rag-diagnostic-4-2026-12-11/held-005.json)（运行后独立重查，不是注入回放）
- [脱敏账本](experiments/p2g-rag-diagnostic-4-2026-12-11/ledger.json)
- [机器可读摘要](experiments/p2g-rag-diagnostic-4-2026-12-11/run-summary.json)
- [定价与费用上界](experiments/p2g-rag-diagnostic-4-2026-12-11/pricing-evidence.json)
