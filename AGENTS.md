# LEMO 智能体入口

开始任务前通读 [CLAUDE.md](CLAUDE.md)。它是项目规则、验证顺序与收尾要求的唯一来源，适用于所有编辑器和智能体。

- 初次进入仓库，读 [README](README.md) 找业务与代码入口。
- 每个开发对话默认按影响范围验证。按 [CLAUDE.md](CLAUDE.md#验证闸门) 在功能工作树运行 `node scripts/ci-impact.mjs`，改动扩大或交付前重新计算。高风险和未知范围自动全量。见[增量验证](docs/CI.md)。
- **所有改动（含文档、一行修复）一律走「独立工作树 → 功能分支 → PR → CI → 合并」，禁止直推 `main`**；合并与发版需用户当轮明示。详见[Fork 与 PR 流程](docs/CONTRIBUTING.md)与工作守则红线 12。
- 按任务查 [LESSONS](docs/LESSONS.md) 对应小节；界面任务另见工作守则的 UI 技能要求。
- 划分模块与准备 PR，见[模块地图](docs/MODULES.md)和[Fork 与 PR 协作流程](docs/CONTRIBUTING.md)。
- 接续其他会话，使用[任务交接指南](docs/HANDOFF.md)；同时分工时使用[并行协议](docs/PARALLEL.md)。
