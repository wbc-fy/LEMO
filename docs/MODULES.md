# LEMO 模块地图

查集合归属、跨模块关联、读写入口与恢复范围，见[数据地图](DATA-MAP.md)。

LEMO 按业务模块维护，主站由 Next.js、PocketBase 和独立加工 worker 组成。一个功能的 UI、API、数据库规则与测试可以放在同一个 PR。并行任务先划定文件归属，再用各自的分支和工作树提交。

| 业务 | 主站入口 | 数据访问与维护边界 |
| --- | --- | --- |
| 论坛、广场 | `src/features/feed/`、`src/app/posts/` | [查询](../src/lib/api/posts/queries.ts)、[评论与订阅](../src/lib/api/posts/comments.ts)、[本机副本](../src/lib/api/posts/local.ts)、[发布与编辑](../src/lib/api/posts/publishing.ts)、[草稿](../src/lib/api/posts/drafts.ts) |
| 账号与互动 | `src/features/auth/`、`src/lib/interactions.ts` | [用户](../src/lib/api/users.ts)、[互动](../src/lib/api/interactions.ts)、[同步](../src/lib/api/core/interaction-sync.ts)、[本地存储](../src/lib/api/interaction-storage.ts) |
| 私信、通知、关注 | `src/features/messages/`、`src/features/notifications/` | [私信](../src/lib/api/messages.ts)、[通知](../src/lib/api/notifications.ts)、[关注](../src/lib/api/follows.ts) |
| 改件 | `src/features/modparts/`、`src/app/api/mod-parts/` | [索引](../src/lib/api/modparts/catalog.ts)、[投稿与续编](../src/lib/api/modparts/authoring.ts)、[播放与信标](../src/lib/api/modparts/delivery.ts)、[统计](../src/lib/api/modparts/statistics.ts)、[加工状态](../src/lib/api/modparts/jobs.ts) |
| 展柜、预拼装 | `src/features/cabinet/`、`src/features/build/` | [展柜](../src/lib/api/cabinet.ts)、[预拼装](../src/lib/api/build.ts) |
| 运营 | `src/features/admin/` | [用户与敏感词](../src/lib/api/admin/users.ts)、[治理与举报](../src/lib/api/admin/governance.ts)、[巡查](../src/lib/api/admin/moderation.ts)、[内容管理](../src/lib/api/admin/content.ts)，公告、概览和运维在各自文件 |
| 小乐与模型工具 | [对话](../src/features/agent/)、[桌宠](../src/features/mascot/)、[工具箱](../src/app/tools/) | [对话接口](../src/app/api/agent/)、[模型与工具调度](../src/lib/agent/)、[工具计算](../src/lib/tools/)、[会话与额度钩子](../backend/pb_hooks/agent.pb.js) |
| 官方机构 | `src/features/official/` | [机构](../src/lib/api/orgs.ts) |
| PocketBase 权限与事件 | [迁移](../backend/pb_migrations/)、[钩子](../backend/pb_hooks/) | 集合权限、审核、计数、实时事件，后端侧负责写规则 |
| 模型加工 | [worker](../worker/) | 加工、任务轮询与存储适配 |
| Java 备选 | [实验后端](../experiments/backend-lab-r2/README.md) | 独立 Compose、实验数据库和压测 |

页面的现有 API 导入路径继续可用。新实现通过同域入口或实际模块导入。包内实现引用具体文件，避免从全站 API 汇总入口回导。共享数据层位于 [core](../src/lib/api/core/)，包含 PB 行读写、媒体、作者映射、身份、序列化、会话启动与互动同步。

两个 PR 都需要调整同一个字段、迁移或钩子时，先由一个 PR 确定共享契约。各业务 PR 在自己的工作树开发并依序合并。详见 [Fork 与 PR 流程](CONTRIBUTING.md)和[并行协议](PARALLEL.md)。
