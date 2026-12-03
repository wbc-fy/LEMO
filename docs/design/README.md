# 设计规范与品牌系统

本目录集中存放 UI/UX、品牌与角色规范。工程实现见 `src/styles/`，3D 资产工艺见 [BUILD.md](../BUILD.md)，产品方向与批次计划见 [docs/planning/](../planning/README.md)。

| 文件 | 内容 | 状态 |
| --- | --- | --- |
| [LEMO-UI-UX-前端设计规范-V1.0.docx](LEMO-UI-UX-前端设计规范-V1.0.docx) | 12 章：体验原则、视觉变量、字体间距圆角、通用组件、四入口模板、3D 工作台、展柜、内容与官方身份、可用性、工程约定、验收清单 | 2026-10 历史基线（蓝色主题），结构与组件章节仍可参考；色值以 `tokens.css` 为准 |
| [BRAND-SYSTEM.md](BRAND-SYSTEM.md) | 品牌定位、视觉语言、小乐角色规范、全站应用、动画资产、落地阶段（文字版） | 2026-12-02 提案。桌宠、小乐对话与工具箱已上线，品牌色仍待确认 |
| [LEMO-Brand-System-V1.0.docx](LEMO-Brand-System-V1.0.docx) | 同上的 Word 原件，含 3 张概念图 | 与 Markdown 同源；素材授权未完成前不对外分发 |

## 口径（避免读到过期规范）

1. **现行可执行视觉值以 [src/styles/tokens.css](../../src/styles/tokens.css) 为准。** 品牌 V1.0 提出的 `--lemo-primary: #C73560`、`--lemo-brand: #EB6387` 等仍是提案；落 Token 需单独 PR + 真机验收（360/390/960/1280 四档）。
2. **按用途查阅对应的 V1.0 文档。** UI/UX V1.0 记录项目初始的蓝色基线，品牌 V1.0 记录 2026-12 的粉色提案。当前小乐功能见[模块地图](../MODULES.md)，上线状态见[发布记录](../../CHANGELOG.md)。
3. **角色素材与设计原图按品牌文档的建议独立归档。** `public/mascot/` 只放已验收上线的网页资产；未授权素材与凭据不进公开仓库。
4. 改 UI 前先读本目录；字段与数据改动走 [CLAUDE.md](../../CLAUDE.md) 的字段 checklist，不要套用设计文档里的旧章节号。
