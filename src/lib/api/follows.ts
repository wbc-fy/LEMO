/**
 * 关注域（数据访问层拆分模块，批次4 新增）—— follows 集合读写。
 * 服务端约束（迁移 1792441600/1792441601）：
 *   - create/delete 规则 ownerId=@request.auth.id（只能以自己身份关注/取关）；
 *   - UNIQUE(ownerId,targetId) 索引防重复关注（并发兜底）；update 仅超管；
 *   - list/view 公开（粉丝列表与关注状态任何人可查）；
 *   - 关注通知由服务端钩子生成（notifier.pb.js），前端不写 notifications。
 * ⚠️ follows 无 legacyId：纯服务端实体（无离线/mock 对应，"每行 legacyId"约定的
 *   唯一豁免，见迁移注释）→ 读取不经 withId，直接用 PB 行 id。
 * 防循环规则②：本文件只 import core + 六叶子；users 行映射用内核 mapUserRow。
 */
import { pb, sessionUserId } from "../pocketbase";
import { followSchema, parseRow } from "../schemas";
import type { User } from "../types";
import { currentOwnerId, isUniqueConflict, listRows, mapUserRow, mockReturn, q, remoteBoot, rk } from "./core";
import type { Row } from "./core";

/* ---------- 关注状态 ---------- */

/**
 * 当前会话是否已关注 targetId（FollowButton 挂载初态）。
 * 未登录/离线/mock 模式 → false；查询失败一律视为未关注（可再点重试，不阻塞 UI）。
 */
export async function getFollowState(targetId: string): Promise<boolean> {
  const remote = await remoteBoot();
  if (!remote || !sessionUserId() || !targetId) return false;
  try {
    await pb()
      .collection("follows")
      .getFirstListItem(`ownerId=${q(currentOwnerId())} && targetId=${q(targetId)}`, {
        requestKey: rk(),
      });
    return true;
  } catch {
    return false; // 404 无行 / 规则拒绝 / 网络异常：按未关注处理
  }
}

/**
 * 切换关注状态，返回新状态（true=已关注）。
 * 远程 only：离线/未登录抛错，由 FollowButton 捕获 toast——不做静默假成功
 * （同 addComment 的先例）。乐观更新与回滚在 UI 层，本函数只报真值。
 * 并发幂等：create 撞 UNIQUE 索引（双击/多设备同刻）→ 状态即"已关注"，返回 true。
 */
export async function toggleFollow(targetId: string): Promise<boolean> {
  if (!(await remoteBoot())) {
    throw new Error("离线模式无法执行关注操作，请检查网络后重试");
  }
  if (!sessionUserId()) throw new Error("请先登录后再关注");
  const me = currentOwnerId();
  if (targetId === me) throw new Error("不能关注自己");
  const existing = await pb()
    .collection("follows")
    .getFirstListItem<Row & { id: string }>(`ownerId=${q(me)} && targetId=${q(targetId)}`, {
      requestKey: rk(),
    })
    .catch(() => null);
  if (existing) {
    await pb().collection("follows").delete(existing.id);
    return false;
  }
  try {
    await pb().collection("follows").create({ ownerId: me, targetId });
    return true;
  } catch (err) {
    // UNIQUE 冲突 = 另一设备/并发已关注：幂等返回目标状态，不当失败处理。
    // 判定走 isUniqueConflict（批次4 同款字符串写法永不命中的潜伏 bug，批次6 一并修）
    if (isUniqueConflict(err)) return true;
    throw err;
  }
}

/* ---------- 关注 / 粉丝列表 ---------- */

/**
 * 关注列表（direction=following）或粉丝列表（direction=followers）。
 * follows 行（-created 新在前）→ 对端 userId → users 批量 in-filter → mapUserRow，
 * 输出保持 follows 时间序；对端用户已注销的行静默跳过。
 * stats 为同步骨架值（列表行只展示头像/名字/handle，不需要统计真值；
 * 需要真值的场景走 users.getUserStats）。离线/mock → 空列表。
 */
export async function getFollowUsers(
  userId: string,
  direction: "following" | "followers"
): Promise<User[]> {
  const remote = await remoteBoot();
  if (!remote || !userId) return mockReturn<User[]>([]);
  try {
    const ownerKey = direction === "following" ? "ownerId" : "targetId";
    const otherKey = direction === "following" ? "targetId" : "ownerId";
    const rows = await listRows("follows", `${ownerKey}=${q(userId)}`, "-created");
    const follows = rows
      .map((r) => parseRow(followSchema, r))
      .filter((f): f is { id: string; ownerId: string; targetId: string } => f !== null);
    const ids = follows.map((f) => f[otherKey as "ownerId" | "targetId"]).filter(Boolean);
    if (!ids.length) return [];
    const userRows = await listRows("users", `(${ids.map((id) => `id=${q(id)}`).join(" || ")})`);
    const byId = new Map(userRows.map((r) => [String(r.id), mapUserRow(r)]));
    return ids.map((id) => byId.get(id)).filter((u): u is User => Boolean(u));
  } catch {
    return []; // 查询失败：空列表（页面显示空态，不崩）
  }
}
