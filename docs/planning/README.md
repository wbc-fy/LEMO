# 项目规划与对外文书

本目录集中存放产品方向、待办、指标、市场调研与对外治理文书。**工程类文档**（构建、部署、运维、模块地图、经验教训）仍在 `docs/` 根目录；《LEMO UI/UX 前端设计规范 V1.0》等设计文档也在 `docs/` 根目录。

| 文件 | 用途 | 维护纪律 |
| --- | --- | --- |
| [PLAN.md](PLAN.md) | 中期规划 v2，产品方向的唯一真相源 | 方向性决定先改这里，再拆任务 |
| [TODO.md](TODO.md) | 未开工项与触发条件 | 开工即挪出；成果进 CHANGELOG，不回写本文 |
| [EXPERIENCE-ROADMAP.md](EXPERIENCE-ROADMAP.md) | 全站体验与后端完善计划（分页面、分批次） | 以批次「退出条件」为开工/收口依据 |
| [METRICS.md](METRICS.md) | 指标字典与实测台账 | 只记口径与实测；LIVE 块由 `scripts/metrics-refresh.mjs` 刷新 |
| [MARKET.md](MARKET.md) | 市场调研（外部事实层） | 只陈述外部资料，不翻转 PLAN 的待验证假设 |
| [COMMUNITY.md](COMMUNITY.md) | 社区公约、防骗提示与平台监管规则 | 每条机制都要对应已实现行为；未收口写进文末 |
| [LEMO-产品规划-V1.0.docx](LEMO-产品规划-V1.0.docx) | 2026-10-16 产品功能规划基线（Word 原件） | 历史基线；新决策以 PLAN.md 为准 |
| [LEMO-Agent-开发拓展计划书-V1.0.docx](LEMO-Agent-开发拓展计划书-V1.0.docx) | 小乐 Agent 的产品定位、路线图与阶段闸门、能力建设、技术架构、安全与验收（2026-12-02） | 执行以阶段闸门为准；技术契约与代码冲突时以现行代码/迁移为准 |

相关入口：

- 文档总索引：[docs/README.md](../README.md)
- 发版与验收记录：[CHANGELOG.md](../../CHANGELOG.md)
- 部署与运维：[DEPLOY.md](../DEPLOY.md)、[OPERATIONS.md](../OPERATIONS.md)
