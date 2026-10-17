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

## 后端接入说明

数据访问层 `src/lib/api.ts` 是唯一取数入口：

- 每个函数当前返回本地 mock（带模拟延迟 `apiConfig.mockLatencyMs`）；
- 接入后端时，把函数体替换为 `fetch(apiConfig.baseUrl + ...)` 即可，
  入参/出参类型（`src/lib/types.ts`）不变，页面零改动；
- 首版用 localStorage 模拟持久化的数据（藏品录入、收藏集、拼装存档、点赞），
  均已在 `config.ts → storageKeys` 登记，接入后对应替换为接口。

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
