import { pb, sessionUserId } from "../../pocketbase";
import { isUniqueConflict, q, remoteBoot, rk } from "../core";

/**
 * 改件点赞（2026-12-03，概念图 05 底栏的 ♡）。
 *
 * 数据面：`mod_part_likes`（迁移 1797300000），规则只对本人开放，所以：
 * - 「我赞过没有」= 查自己那一行；
 * - 「共多少个赞」= 集合的 totalItems（不加冗余计数列，详情页一处读、聚合成本可接受）。
 *
 * 离线/未登录一律抛错，由 UI 给登录入口或提示（不伪造本地计数）。
 */
interface LikeRecord {
  id: string;
  partId: string;
}

async function owner(expectedOwnerId?: string) {
  if (!(await remoteBoot())) throw new Error("暂时无法连接点赞服务");
  const userId = sessionUserId();
  if (!userId) throw new Error("请先登录");
  if (expectedOwnerId && expectedOwnerId !== userId) throw new Error("登录状态已变更，请重试");
  return userId;
}

async function findLike(userId: string, partId: string) {
  const res = await pb()
    .collection("mod_part_likes")
    .getList<LikeRecord>(1, 1, {
      filter: `ownerId=${q(userId)} && partId=${q(partId)}`,
      fields: "id,partId",
      requestKey: rk(),
    });
  return res.items[0];
}

/** 当前作品的总赞数（公开计数；规则只允许本人读行，但 totalItems 对未登录也会被 403 挡住，
 *  所以调用方只在登录后可读——未登录时 UI 显示 ♡ 而不显示数字，与概念图一致）。 */
export async function getModPartLikeCount(partId: string) {
  await owner();
  const res = await pb()
    .collection("mod_part_likes")
    .getList<LikeRecord>(1, 1, { filter: `partId=${q(partId)}`, fields: "id", requestKey: rk() });
  return res.totalItems;
}

export async function isModPartLiked(partId: string, expectedOwnerId?: string) {
  return Boolean(await findLike(await owner(expectedOwnerId), partId));
}

export async function setModPartLiked(partId: string, liked: boolean, expectedOwnerId?: string) {
  const ownerId = await owner(expectedOwnerId);
  const collection = pb().collection("mod_part_likes");
  if (liked) {
    try {
      await collection.create({ ownerId, partId }, { requestKey: rk() });
    } catch (error) {
      // 唯一索引撞车 = 已经赞过，当成功
      if (!isUniqueConflict(error)) throw error;
    }
    return;
  }
  const existing = await findLike(ownerId, partId);
  if (!existing) return;
  try {
    await collection.delete(existing.id, { requestKey: rk() });
  } catch (error) {
    if ((error as { status?: number })?.status !== 404) throw error;
  }
}
