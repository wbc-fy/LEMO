/**
 * 用户域（数据访问层拆分模块 2/8）—— Phase 2 已接真实账号体系（批次2），
 * 批次4 接真实服务端统计（getUserStats）。模式详见 ./index.ts 总纲；本域特有：
 *   - 身份统一出口 currentOwnerId()（= 会话 ID，mock 模式回落演示 u1）在此再导出，
 *     消费方（页面/hook）一律经此拿"当前归属 ID"，不再直连 CURRENT_USER_ID；
 *   - getCurrentUser/getUserByHandle 远程优先（PB users 记录 → User）；mock 回落
 *     仅离线/本地演示放行（批次8：生产远程无此人 → undefined/throw，页面 404、UI 走登录引导）；
 *   - 行映射骨架 mapUserRow 沉在 core（follows 域共用，防循环规则②），本域在其上
 *     异步补真实 stats（六路 totalItems 并行）。
 * 关键：远程模式下一切用户 ID 用真实 PB id（会话/按 handle 查得），与 mock "u1"
 *   两套身份空间在 currentOwnerId() 收口——mock 种子数据仍归 u1，仅 mock 模式命中。
 */
import { CURRENT_USER_ID, findUserByHandle, findUserById } from "../mock";
import { currentUserRecord, pb } from "../pocketbase";
import type { User } from "../types";
import { EMPTY_STATS, demoLocal, mapUserRow, mockReturn, q, remoteBoot, rk } from "./core";
import type { Row } from "./core";

/* ---------- 身份出口（Phase 2：会话 ID 优先，mock 模式回落演示身份） ---------- */

/** 演示身份（mock 种子数据归属，mock 模式下的当前用户）；保留供 mock 回落与种子匹配 */
export { CURRENT_USER_ID } from "../mock";

/** 当前归属 ID 的统一出口（定义在 core，内核可复用；此处再导出进公开面）：
 *  有 PB 会话 → 真实用户 ID；mock 模式/未登录 → 演示身份 "u1"。消费方零感知切换。 */
export { currentOwnerId } from "./core";

/* ---------- 真实统计（批次4：服务端计数聚合，替换 mock stats 借用） ---------- */

/**
 * 服务端聚合统计：六路 getList(1,1,{filter}) 并行，只取 totalItems 不取行。
 * 六集合 list 规则均公开（follows/posts/owned_models/virtual_collectibles/
 * collection_sets 见迁移 1792229127 系列 + 1792441600），RSC 服务端匿名可直调；
 * 单路失败（规则/网络）独立回落 0，不拖垮整组。
 */
export async function getUserStats(userId: string): Promise<User["stats"]> {
  const remote = await remoteBoot();
  if (!remote || !userId) return EMPTY_STATS;
  const count = (collection: string, filter: string): Promise<number> =>
    pb()
      .collection(collection)
      .getList(1, 1, { filter, requestKey: rk() })
      .then((r) => r.totalItems)
      .catch(() => 0);
  const [following, followers, posts, collections, virtual, sets] = await Promise.all([
    count("follows", `ownerId=${q(userId)}`),
    count("follows", `targetId=${q(userId)}`),
    count("posts", `authorId=${q(userId)}`),
    count("owned_models", `ownerId=${q(userId)}`),
    count("virtual_collectibles", `ownerId=${q(userId)}`),
    count("collection_sets", `ownerId=${q(userId)}`),
  ]);
  return { collections, virtual, sets, posts, following, followers };
}

/* ---------- PB 记录 → 前端 User ---------- */

/**
 * PB users 记录 → 前端 User（批次4 起异步）：骨架映射（core.mapUserRow）+
 * 真实服务端统计覆盖。远程不可用时调用方走 mock 回落（不进本函数），
 * getUserStats 单路失败按 0 诚实展示（不再借用 mock stats 造假）。
 */
async function mapRecordToUser(rec: Row): Promise<User> {
  const base = mapUserRow(rec);
  const stats = await getUserStats(base.id);
  return { ...base, stats };
}

/* ---------- 用户查询（远程优先 + mock 回落） ---------- */

/**
 * 当前登录用户：
 * - 先确保会话（remoteBoot 触发 ensureSession：真实账号复用持久化会话 / 首访自动演示登录）；
 * - 有会话 → 映射真实 PB 记录（真实 id + 真实 stats）；
 * - 无会话：离线/本地演示 → 回落 mock u1（演示体验不变）；生产远程 → throw
 *   「未登录」（批次8：比返回 mock u1 诚实——消费方 useAuth/publish 均 catch→null，
 *   useAuth INITIAL 本就 user:null，UI 走 loggedOut 分支展示登录引导）。
 * 注：登出态由 UI 层用 sessionUserId() 门控（展示登录引导），不依赖本函数返回值。
 */
export async function getCurrentUser(): Promise<User> {
  const remote = await remoteBoot();
  const rec = currentUserRecord();
  if (rec) return mapRecordToUser(rec);
  if (remote && !demoLocal()) throw new Error("未登录：无当前用户会话");
  const user = findUserById(CURRENT_USER_ID);
  if (!user) throw new Error("当前用户不存在（mock 数据异常）");
  return mockReturn(user);
}

/**
 * 按 handle 查用户（公开主页 /u/[handle] 使用）：
 * - 远程优先查 PB users（users list/view 规则公开读，见批次2 规则迁移）；
 * - 批次8：生产远程无此 handle/查询失败 → undefined（页面 notFound 404，
 *   /u/suzaku 等 mock 档案页不再在生产渲染）；离线/本地演示 → 回落 mock
 *   （保证公开主页在演示模式仍可渲染）。
 */
export async function getUserByHandle(handle: string): Promise<User | undefined> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const rec = await pb()
        .collection("users")
        .getFirstListItem<Row>(`handle=${q(handle)}`, { requestKey: rk() });
      if (rec) return await mapRecordToUser(rec);
    } catch {
      /* 规则未放开(403)/查询失败 → 走下方门控 */
    }
    if (!demoLocal()) return undefined;
  }
  return mockReturn(findUserByHandle(handle)); // 离线回落 / 本地演示
}

/* 批次4 清理：getFeaturedUsers（首页侧边栏"活跃玩家"）删除——消费方
   HomeSidebar/PlazaCard 早已无人 import（死代码），按批次4 计划一并移除。 */

/* ---------- 会话读取便捷出口（转发自 pocketbase，消费方经 api 统一拿） ---------- */

export { sessionUserId, sessionHandle } from "../pocketbase";
