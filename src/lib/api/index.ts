/**
 * ============================================================
 * 乐模 LEMO —— 数据访问层（API 层）
 * ============================================================
 * M2 后端接入（PocketBase）——本包（api/ 目录，经 index 解析为 @/lib/api）
 * 仍是全站唯一数据出入口：
 *
 *   1. 内容数据（用户资料/官方机构/拼装型号/广告位/成就）暂留 mock，
 *      Phase 2 迁入后端 CMS；
 *   2. 用户数据（藏品入库/虚拟收藏/收藏集/用户发帖/拼装会话/
 *      点赞收藏/通知）走 PocketBase：
 *        - 远程权威：读 = 远程行 + localStorage 副本，按 id 去重合并；mock 垫底
 *          仅离线回落或本地演示放行（core.demoLocal 门控，批次8——生产远程
 *          一律只出真实数据，远程查询失败给空结果诚实展示、不回落 mock）；
 *        - 本地优先 + 写穿：会话/点赞/收藏同步写本地（读取是同步的、
 *          断网可用），再异步写穿到服务器，失败静默降级（§09.2）；
 *        - 首次启动把 localStorage 存量数据一次性迁移上服务器
 *          （守卫键 lemo.migrated.v1），并把其他设备的会话/互动拉回本地；
 *   3. 远程不可达（未启动/弱网/离线）→ 自动回落 mock + localStorage，
 *      全站功能不崩溃、不白屏（mock 出现的两种场景之一；另一种是本地演示，见上）；
 *   4. 身份：本地开发用演示账号自动登录（demo@lemo.local），数据挂在
 *      mock 身份 u1/suzaku 上；正式版接入真实注册登录后，把 ownerId
 *      换成会话 ID 即可，页面与组件层零改动。
 *
 * 远程行约定：每条记录带 legacyId 文本字段 = 前端使用的稳定 ID
 * （客户端生成），读取时映射回 id —— 发布/入库后 URL 与本地引用
 * 立即稳定，无需等服务器分配 ID（规范 §04.2 弱网体验）。
 *
 * ------------------------------------------------------------
 * 2026-10 模块化拆分导览（原 api.ts 793 行单文件 → 本目录 11 文件）：
 *   core.ts          —— 共享工具/序列化器 ×5/远程启动链/demoLocal mock 垫底门控
 *                       （remoteBoot 唯一公开导出，其余为包内导出；
 *                       先沉底是防循环依赖的先决步骤）
 *   users.ts         —— 演示身份出口 + 用户查询（Phase 2 接真实账号）
 *   posts.ts         —— 论坛/广场/帖子查询/本地发布
 *   orgs.ts          —— 官方机构（Phase 2 迁 CMS）
 *   cabinet.ts       —— 实体藏品/虚拟收藏/收藏集（含广场消费的 getFeaturedSets）
 *   build.ts         —— 型号资料/会话存档/虚拟收藏发放
 *   interactions.ts  —— 点赞/收藏的存储与写穿（lib/interactions.ts = 事件广播与 hook）
 *   notifications.ts —— 消息通知（批次4：服务端钩子产行 + ownerId 过滤 + realtime 订阅）
 *   follows.ts       —— 关注/粉丝（批次4：follows 集合读写、状态切换、双向列表）
 *   reports.ts       —— 内容举报（批次6③：reports 集合提交/本人记录，处置在 PB 后台）
 *   admin.ts         —— 运营后台（批次7：/admin 中文可视化管理——概览统计/举报处置/
 *                       敏感词/用户管理(封禁·指认)/内容巡查/公告发布 + 首页横幅公开读）
 *   messages.ts      —— 私信与拉黑（批次12：private_messages/user_blocks 读写 +
 *                       realtime 订阅 + read/hide 数据路由消费；零 mock 首例——
 *                       隐私语义实体不做假数据，离线/未登录一律空态）
 * 防循环四规则：
 *   ① core 只 import config/mock/pocketbase/schemas/types/utils 六叶子；
 *   ② 域文件只 import core + 六叶子，域间互相 import 一律禁止；
 *   ③ 本文件只 re-export、禁止逻辑；
 *   ④ 禁止 export * from "./core"（内部工具不泄入公开面，仅具名导出 remoteBoot）。
 * 调用方零改动：20 个 import "@/lib/api" 的消费方解析到本 barrel，
 *   公开面 = 原 api.ts 全部导出（含 CURRENT_USER_ID）。
 */

/* 远程启动（唯一从 core 泄入公开面的运行时导出）；批次13④：PhotoEdit 类型导出
   （AddItemSheet 等 UI 调用方构造多图编辑意图需显式类型——type-only 不泄运行时工具） */
export { remoteBoot } from "./core";
export type { PhotoEdit } from "./core";

/* 十二个域（公开面 = 各域 export 的并集；follows 批次4 关注域、reports 批次6 举报域、admin 批次7 运营后台域、messages 批次12 私信与拉黑域、modparts M0 改件索引域） */
export * from "./users";
export * from "./posts";
export * from "./orgs";
export * from "./cabinet";
export * from "./build";
export * from "./interactions";
export * from "./notifications";
export * from "./follows";
export * from "./reports";
export * from "./admin";
export * from "./messages";
export * from "./modparts";
