# 乐模 LEMO · 成果日志

## v0.2.0（2026-10-18）—— M2–M4：真实 3D 工作台 · 后端接入 · 表单与发布体系

### 🧊 真实 3D 预拼装（M2 核心）
- 引入 **three.js + @react-three/fiber + @react-three/drei**，3D 工作台从"交互完整的空壳"升级为**真实渲染**
- 新增工作台组件族：Viewport3D / PartMesh / LabelLayer / PartInfoPanel / SceneFit / ViewportModeRig / WorkbenchTopbar / WorkbenchDrawer / ControlBar / CompleteOverlay / SourceInfoSheet
- 程序化零件几何（partGeometry）与装配计划（assemblyPlan）；零件拾取高亮、水口标注、2D 零件层降级方案（PartLayer2D）
- **zustand** 管理拼装会话状态（workbenchStore / useBuildSession），尊重"减少动态效果"系统偏好
- 完成闭环：完成覆盖层 → 发放虚拟收藏（异步：本地写入 + PocketBase 写穿）→ 写入展柜虚拟分区
- 真机验证闸门：`npm run verify:3d`（scripts/verify-3d.mjs，12 项断言）；配套清存档脚本 clear-verify-storage.mjs、路由截图 shot-routes.mjs

### 🔌 后端接入（PocketBase，M2）
- 本地演示后端：**backend/setup.mjs** 幂等初始化 7 个业务集合
  （owned_models / virtual_collectibles / collection_sets / notifications / posts / build_sessions / user_interactions）+ 演示账号
- 二进制、数据库、下载包均不入库（.gitignore），仅保留初始化脚本，环境可一键重建
- 数据访问层重构：**api.ts 单文件 793 行 → src/lib/api/ 九模块**
  （core / users / posts / orgs / cabinet / build / interactions / notifications），附防循环依赖四规则
- 同步架构：**本地优先 + 远程写穿**，失败静默降级；远程不可达自动回落 mock + localStorage（不崩溃不白屏）；
  首次启动一次性迁移 localStorage 存量数据上服务器（守卫键 lemo.migrated.v1）
- **legacyId 约定**：客户端生成稳定 ID，发布后 URL 与本地引用立即稳定，无需等服务器分配（弱网体验，规范 §04.2）
- PocketBase SDK 单实例 + /api/health 自动探测，后端晚启动也能自动切入远程模式（src/lib/pocketbase.ts）

### 🗂 展柜与个人资料（M3）
- 展柜分区重构：PhysicalSection / VirtualSection / SetsSection / CabinetHeader，实体与虚拟严格分区
- 型号详情 Sheet（ModelDetailSheet）、型号/心愿选择器（ModelPicker / WishPicker）、封面选择（CoverPicker）
- useCabinetData 统一数据 hook；收藏集预设模块（collectionPresets）
- 个人页点赞/收藏列表与 ProfileTabs 交互完善

### 📝 表单与发布体系（M4）
- 引入 **react-hook-form + zod + @hookform/resolvers**，校验 schema 集中管理（formSchemas / schemas）
- 字段级内联错误提示（藏品录入、收藏集编辑、发布页全覆盖）
- 草稿自动保留与恢复（useDraftForm），失败可重试
- 发布完整闭环：藏品保存 → 收藏集块编辑（BlockList）→ 发布，预览即发布效果

### 🎨 UI 基础设施升级
- **Radix UI 原语**接入：Dialog / Tabs / Toast（可访问性底座：焦点管理、读屏、键盘导航）
- components.css 1,167 行单文件 → **src/styles/components/ 模块化拆分**
- 图标体系重构：Icons.tsx → components/ui/icons/ 目录化
- 帖子组件统一重构至 components/post/（移除旧 NoteCard / WaterfallFeed）

### ✅ 质量与规模
- `tsc --noEmit` 类型检查 **0 错误**
- 本轮改动：已跟踪文件 +2,742 / −3,731 行（大规模重构），新增源码约 3 万行（含锁文件与脚本）
- 新增运行时依赖 8 个：three / @react-three/fiber / @react-three/drei / zustand / zod / react-hook-form / @hookform/resolvers / pocketbase（+ 3 个 Radix 包）
- 里程碑截图证据 28 张（.shots/：3d-* / m2-* / m3-* / m4-* / workbench-3d-*）

---

## v0.1.0（2026-10-17）—— 前端首版 + 仓库建立

- **Next.js 15（App Router）+ React 19 + TypeScript** 前端首版：13 个页面、15 个基础 UI 组件、24 个业务组件（TS/TSX 7,883 行 + CSS 1,713 行）
- 双核心交互骨架：首页三标签（广场/论坛/官方）、3D 工作台（交互空壳）、数字展柜与收藏集编辑器
- 工程化底座：设计 Token（tokens.css）、参数集中管理（config.ts）、数据访问层唯一入口（api.ts，mock）
- 设计文档归档至 docs/（《LEMO_UI_UX_前端设计规范_V1.0》《LEMO_v1》）
- GitHub 私人仓库建立（wbc-fy/LEMO）；安全清理：浏览器敏感数据（.shots/edge-profile/，2,393 个文件）彻底排除出库

---

## 下一步（Roadmap）
- Phase 2：真实多用户注册登录（替换演示账号，ownerId 收紧为会话 ID）、内容数据迁入后端 CMS
- 3D 资产升级：真实模型资产管线（当前为程序化几何）
- 部署：前端上云 + 托管 PocketBase 实例
