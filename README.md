# 乐模 LEMO · 前端首版

以 **3D 真实预拼装** 和 **个人数字展柜** 为双核心的模型爱好者社区前端。
依据《LEMO 产品功能规划 V1.0》与《LEMO UI/UX 前端设计规范 V1.0》构建。

## 快速开始

```bash
npm install     # 安装依赖（已完成可跳过）
npm run dev     # 开发模式，浏览器打开 http://localhost:3000
npm run build   # 生产构建（含类型检查）
npm run start   # 启动生产构建
npm run typecheck # 仅类型检查
```

技术栈：Next.js 15（App Router）+ React 19 + TypeScript，无其他运行时依赖。

## 目录结构（对应设计规范 §10.1）

```
src/
  app/                          # 路由与页面
    page.tsx                    # 首页：推荐广场 / 论坛 / 官方（三标签）
    build/page.tsx              # 预拼装型号列表
    build/[modelId]/page.tsx    # 3D 工作台（全屏，隐藏底部导航）
    cabinet/page.tsx            # 我的数字展柜
    u/[handle]/page.tsx         # 玩家公开主页与展柜
    u/[handle]/collections/[id] # 公开收藏集
    posts/[id]/page.tsx         # 统一帖子详情（广场/论坛共用）
    official/[slug]/page.tsx    # 官方账号主页
    me/page.tsx                 # 我的（账户与设置）
    layout / loading / error / not-found  # 骨架与全局状态
  components/ui/                # 基础组件（Button/Tabs/Sheet/Toast/状态组件…）
  features/
    feed/                       # 广场/论坛内容卡片、首页三面板
    cabinet/                    # 展柜视图、藏品录入、收藏集编辑器
    build/                      # 型号列表、3D 工作台（动态加载）
    official/                   # 官方主页头部
  lib/
    types.ts                    # 全局数据契约（对应规划 §08 核心对象）
    config.ts                   # ★ 业务参数集中地（导航/板块/状态/开关/存储键）
    api.ts                      # ★ 数据访问层（现为 mock，后端接入只改这里）
    utils.ts                    # 防御性工具（存储容错/时间格式化等）
    mock/                       # 演示数据（用户/帖子/展柜/型号…）
  styles/
    tokens.css                  # ★ 设计 Token（颜色/间距/圆角/字体，规范 §02–03）
    globals.css                 # 重置与布局基础
    components.css              # 通用组件样式（规范 §04）
```

## 参数修改指南（模块化）

| 想改什么 | 去哪里改 |
|---|---|
| 颜色 / 圆角 / 间距 / 字号 | `src/styles/tokens.css` |
| 底部导航、首页标签、论坛板块 | `src/lib/config.ts` |
| 藏品状态文案、展柜布局档位 | `src/lib/config.ts` |
| 工作台播放速度、自动播放节奏 | `src/lib/config.ts → buildConfig` |
| 广告策略（广场开/论坛关） | `src/lib/config.ts → featureFlags` |
| 演示数据 | `src/lib/mock/*.ts` |

## 后端与部署

后端 = **PocketBase 单二进制**（`backend/`），数据访问层 `src/lib/api/`
（barrel + core 内核 + 八域模块）是全站唯一取数入口：

- **schema 唯一真相源 = `backend/pb_migrations/`**（serve 启动自动应用）；
  服务端事件真相源 = `backend/pb_hooks/`（计数/通知/聚合撤回/浏览去重）；
- `backend/setup.mjs` 只做数据引导（演示账号 + 种子归属收敛），幂等可重跑；
- 读取端三路合并：远程行（权威，legacyId 映射回前端 id）> localStorage 副本
  （离线兜底）> mock 内容（垫底演示）；远程不可达自动整体回落 mock，不白屏；
- 契约边界：远程行经 `src/lib/schemas.ts`（zod）逐行校验，坏行丢弃不崩页；
  `src/lib/types.ts` 仍是唯一数据契约。

**Docker 一键起全站**（批次5⑦ 本地生产化就绪，详见 [docs/DEPLOY.md](docs/DEPLOY.md)）：

```bash
npm run docker:up    # pocketbase(:8090) + web(:3000)，迁移/钩子/演示账号全自动
npm run docker:down  # 停止（数据卷保留）
```

本地开发仍用：`npm run pb:serve` + `npm run pb:setup` + `npm run dev`。
⚠️ `NEXT_PUBLIC_POCKETBASE_URL` 是构建期内联（浏览器可达地址），改值须重新构建。

## 已实现的规范要点

- 四入口底部导航（六大模块 ≠ 六个按钮）；3D 工作台自动全屏并隐藏导航
- 论坛流无商业广告；广场广告位强制「广告/赞助」标识（数据层双保险）
- 实体收藏与虚拟收藏严格分区，不合并计数；虚拟成果不冒充实体拥有
- 工作台：快速/自由模式、1×/2×/4× 变速、上一步/跳过（同步装配状态）、
  时间轴拖拽恢复任意步骤快照、零件编号与水口标注、爆炸视图、
  自动存档与断点恢复、完成徽章并写入展柜虚拟分区
- 收藏集：纵向模块编辑（标题/段落/藏品组/横幅/分隔线）、排序、草稿保留、
  预览=发布效果（共用渲染器）
- 藏品录入最短任务流：拍照 → 名称 → 状态 → 保存；草稿自动保留、失败可重试
- 页面五种状态：骨架屏加载 / 空状态 / 错误说明+重试 / Toast 成功反馈 / 未同步提示
- 可用性：触控目标 ≥44px、WCAG AA 对比度、状态不只靠颜色、
  读屏标签、减少动态效果偏好、桌面 ≥1200px 限宽 1160px、底部安全区适配

## 首版边界（文档明确不做）

站内交易/支付、真实 3D 资产渲染（Three.js 待 M2 接入，工作台为交互完整的空壳）、
AI 自动识别板件、复杂拟真失败模拟（白痕/断件）、自助广告竞价。
