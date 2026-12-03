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

/** 当前会话写入明确的目标状态；旧入口的切换沿用同一套服务端操作。 */
async function writeFollowState(targetId: string, desired: boolean | undefined, expectedOwner: string): Promise<boolean> {
  if (!(await remoteBoot())) throw new Error("暂时无法连接关注服务，请重试");
  if (sessionUserId() !== expectedOwner) throw new Error("登录状态已变化");
  if (!targetId || targetId === expectedOwner) throw new Error("当前无法关注该用户");
  const client = pb();
  const options = { headers: { Authorization: client.authStore.token } };
  const collection = client.collection("follows");
  const existing = await collection.getFirstListItem<Row & { id: string }>(
    `ownerId=${q(expectedOwner)} && targetId=${q(targetId)}`, { ...options, requestKey: rk() },
  ).catch((error: unknown) => {
    if ((error as { status?: number })?.status === 404) return null;
    throw error;
  });
  if (sessionUserId() !== expectedOwner) throw new Error("登录状态已变化");
  const active = desired ?? !existing;
  if (active && !existing) {
    await collection.create({ ownerId: expectedOwner, targetId }, { ...options, requestKey: rk() }).catch((error: unknown) => {
      if (!isUniqueConflict(error)) throw error;
    });
  } else if (!active && existing) {
    await collection.delete(existing.id, { ...options, requestKey: rk() }).catch((error: unknown) => {
      if ((error as { status?: number })?.status !== 404) throw error;
    });
  }
  return active;
}

export function setFollowState(targetId: string, active: boolean, expectedOwner: string): Promise<boolean> {
  return writeFollowState(targetId, active, expectedOwner);
}

export async function toggleFollow(targetId: string): Promise<boolean> {
  if (!(await remoteBoot())) throw new Error("暂时无法连接关注服务，请重试");
  const owner = sessionUserId();
  if (!owner) throw new Error("请先登录后再关注");
  return writeFollowState(targetId, undefined, owner);
}

export interface MyFollowLists {
  following: User[];
  followers: User[];
}

export async function loadMyFollowLists(expectedOwner: string): Promise<MyFollowLists> {
  if (!(await remoteBoot())) throw new Error("暂时无法连接关注服务，请重试");
  if (sessionUserId() !== expectedOwner) throw new Error("登录状态已变化");

  const { following, followers } = await pb().send<{ following: Row[]; followers: Row[] }>(
    "/api/lemo/my-follows", { requestKey: rk() },
  );
  if (sessionUserId() !== expectedOwner) throw new Error("登录状态已变化");
  return { following: following.map(mapUserRow), followers: followers.map(mapUserRow) };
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
