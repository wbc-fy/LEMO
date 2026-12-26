# 项目规划与对外文书

本目录集中存放产品方向、待办、指标、市场调研与对外治理文书。构建、部署、运维、模块地图和经验教训见[文档总索引](../README.md)。UI/UX 与品牌规范见[设计规范目录](../design/README.md)。

| 文件 | 用途 | 维护纪律 |
| --- | --- | --- |
| [迭代指南](WORKFLOW.md) · [项目看板](https://github.com/wbc-fy/LEMO/issues/371) | 从想法到复盘的操作方法。进度只更新在对应 Issue |
| [S1 展柜保存与数据可靠性](S1.md) | 首轮范围、交付顺序、验收练习和退出条件 |
| [PLAN.md](PLAN.md) | 中期规划 v2，产品方向的唯一真相源 | 方向性决定先改这里，再拆任务 |
| [视频生成模块立项与短期开发计划](2026-12-23-video-generation-plan.md) | 私人创作、下载及站外分享的四周验证方案 | 待评审，预算与指标为建议值 |
| [12 月评估实施计划](2026-12-17-optimization-plan.md) | 版本选型、数据可信度、工程与获客的分批验收 | 依赖、建议人日和退出条件按任务编号追踪，实测另记 |
| [TODO.md](TODO.md) | 未开工项与触发条件 | 开工即挪出；成果进 CHANGELOG，不回写本文 |
| [EXPERIENCE-ROADMAP.md](EXPERIENCE-ROADMAP.md) | 全站体验与后端完善计划（分页面、分批次） | 以批次「退出条件」为开工/收口依据 |
| [METRICS.md](METRICS.md) | 指标字典与实测台账 | 只记口径与实测；LIVE 块由 `scripts/metrics-refresh.mjs` 刷新 |
| [MARKET.md](MARKET.md) | 市场调研（外部事实层） | 只陈述外部资料，不翻转 PLAN 的待验证假设 |
| [国内模型收藏与查价工具调查](2026-12-22-model-app-research.md) | 展柜、型号资料和价格追踪竞品对比 | 2026-12-22 调查快照，含试用反馈与验证建议 |
| [COMMUNITY.md](COMMUNITY.md) | 社区公约、防骗提示与平台监管规则 | 每条机制都要对应已实现行为；未收口写进文末 |
| [LEMO-产品规划-V1.0.docx](LEMO-产品规划-V1.0.docx) | 2026-10-16 产品功能规划基线（Word 原件） | 历史基线；新决策以 PLAN.md 为准 |
| [V3-NEXT.md](V3-NEXT.md) | V3.0 下一阶段产品优先级：设计师投稿/认领、无文件改件、实装关联、看板指标、Agent 只读检索 | 只定优先级与判据；开工拆 PR 后回写状态 |
| [LEMO-Knowledge-Engine-V1.0.md](LEMO-Knowledge-Engine-V1.0.md) | 小乐本地 RAG 知识引擎的分阶段实施计划（P0–P5） | 执行闸门与阈值以本文为准；状态与实测回写到 `docs/audit/` 对应报告 |
| [AGENT-ROADMAP.md](AGENT-ROADMAP.md) | 小乐 Agent 的可执行路线图：A–E 阶段、逐条勾选状态、实现约束与现行预算 | 执行以此为准；状态与代码冲突时以现行代码为准并回写本文 |
| [LEMO-Agent-开发拓展计划书-V1.0.docx](LEMO-Agent-开发拓展计划书-V1.0.docx) | 2026-12-02 计划书 Word 原件（历史留档，不再逐条维护） | 只作归档；变更只改 AGENT-ROADMAP.md |
| [2026-12-13-v1-release-checklist.md](2026-12-13-v1-release-checklist.md) | 小乐 V1.0 Release Checklist：P2 剩余集中执行、P3 精简知识库、P4 改件适配证据体系、上线与灰度 | 方案与门槛；执行状态回写 CHANGELOG 与 docs/audit |

相关入口：

- 文档总索引：[docs/README.md](../README.md)
- 发版与验收记录：[CHANGELOG.md](../../CHANGELOG.md)
- 部署与运维：[DEPLOY.md](../DEPLOY.md)、[OPERATIONS.md](../OPERATIONS.md)
