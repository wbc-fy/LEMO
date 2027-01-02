# 乐模 LEMO

乐模是面向改件设计师和模型玩家的作品索引与分享平台。作者可以上传改件、设置授权和展示摆位、关联店铺，并在看板查看下载和店铺访问数据。玩家可以在线预览改件、体验 3D 预拼装、记录个人藏品，也可以在社区分享装机作品。

[访问乐模](https://lemo67.com/) · [架构与产品主线](docs/MODULES.md#两端共用一条产品主线) · [移动端](docs/mobile/README.md) · [更新日志](CHANGELOG.md) · [在途 PR](https://github.com/wbc-fy/LEMO/pulls) · [中期规划](docs/planning/PLAN.md)

## 从这里开始

[文档索引](docs/README.md) · [模块地图](docs/MODULES.md) · [设计规范](docs/design/README.md) · [Fork 与 PR 流程](docs/CONTRIBUTING.md) · [脚本入口](scripts/README.md) · [备选后端](experiments/backend-lab-r2/README.md)

| 你要做什么 | 从哪里开始 |
| --- | --- |
| 接手任务、确认改动范围 | [智能体入口](AGENTS.md) → [工作守则](CLAUDE.md) |
| 理解预拼装与模型资产 | [3D 工艺与资产说明](docs/BUILD.md)、[工作台](src/features/build/) |
| 追踪设计师投稿、预览和加工 | [改件界面](src/features/modparts/)、[签发与播放接口](src/app/api/mod-parts/)、[加工进程](worker/) |
| 查小乐桌宠、对话或模型工具 | [小乐模块](docs/MODULES.md)、[线上工具箱](https://lemo67.com/tools) |
| 查待办、产品决策或社区处置依据 | [待办](docs/planning/TODO.md)、[产品规划](docs/planning/PLAN.md)、[社区公约](docs/planning/COMMUNITY.md) |
| 排查开发问题、运维或交接 | [经验索引](docs/LESSONS.md)、[部署手册](docs/DEPLOY.md)、[运营与备份](docs/OPERATIONS.md)、[任务交接](docs/HANDOFF.md) |

## 代码放在哪里

国内站与国际站共用 `src` 下的 Next.js 应用。`apps` 放发行配置、端入口和后台，`packages` 放可复用的业务规则与组件，`services` 放服务实现。新增代码先查[目录职责和调用方向](docs/MODULES.md#目录职责和调用方向)，再按[影响范围](docs/CI.md)验证。

## 运行架构

| 边界 | 职责与代码入口 |
| --- | --- |
| Next.js App Router / React / TypeScript | [页面路由](src/app/)组织服务端首屏与客户端交互，[业务模块](src/features/)包含改件、预拼装、展柜、论坛、私信和运营后台。工作台在浏览器中用 Three.js 渲染。 |
| 数据访问 | [领域 API](src/lib/api/)供页面和组件调用，处理 PocketBase 行映射、校验与各业务的本机副本策略。展柜等业务使用稳定标识 legacyId；检查跨设备问题时区分本机副本与远程记录。 |
| PocketBase | [迁移](backend/pb_migrations/)定义集合与访问规则，[钩子](backend/pb_hooks/)执行审核、计数、通知等服务端行为，[引导脚本](backend/setup.mjs)负责环境初始化。客户端直接访问后端的写操作也受服务端约束。 |
| Java + MySQL + Redis（本地备选） | 独立 Compose 启动的论坛后端实验，可复跑 SQL 分页、并发点赞和 Redis 缓存。见[启动说明](experiments/backend-lab-r2/README.md)与[实验结论](experiments/backend-lab-r2/docs/report.md)。 |
| 改件加工 | 浏览器取得签名后直传私有 OSS，[worker](worker/index.mjs)领取任务、加工 GLB 并回写状态。STL 使用原件展示路径。 |
| 生产交付 | Caddy 提供 HTTPS 入口。公开模型经 assets.lemo67.com 回源 OSS，私有改件经 mods.lemo67.com 鉴权分发，Next.js 静态产物经 static.lemo67.com 回源主站。社区照片通过 PocketBase 文件接口派生地址。见[生产编排](docker-compose.yml)和[验收历史](CHANGELOG.md)。 |

## 本地开发

Windows 本地开发使用 Node.js、npm 和与[后端镜像](backend/Dockerfile)版本匹配的 PocketBase。将本机可执行文件放在 `backend/pocketbase.exe`。前端开发配置参考[环境变量样例](.env.example)，使用本地后端地址。

1. 在仓库根目录运行 `npm ci` 安装锁定版本的依赖。
2. 在第一个终端运行 `npm run pb:serve`，PocketBase 默认监听 8090，启动时应用迁移。
3. 新环境按[引导脚本说明](backend/setup.mjs)准备本地超管凭据，在另一个终端运行 `npm run pb:setup`。
4. 运行 `npm run dev`，在浏览器访问 [localhost:3000](http://localhost:3000)。开发服务和生产构建共用 .next，切换前按[工作守则](CLAUDE.md)确认进程与端口。

Docker 本地启动、生产环境变量、备份和回滚按[部署手册](docs/DEPLOY.md)执行。CDN、worker 和线上账号策略的最近一次验证环境、日期与结果以[架构与产品主线](docs/MODULES.md#两端共用一条产品主线) · [移动端](docs/mobile/README.md) · [更新日志](CHANGELOG.md)对应发版条目为准。
