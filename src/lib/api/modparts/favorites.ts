import { pb, sessionUserId } from "../../pocketbase";
import { isUniqueConflict, q, remoteBoot, rk } from "../core";
import { getPublishedModPartsByIds } from "./catalog";

/**
 * 改件收藏（2026-12-03，改件详情页固定互动栏的「收藏」）。
 *
 * 数据面：`mod_part_favorites`（迁移 1797200000），一行一条「人 × 作品」，
 * 唯一索引 (ownerId, partId)；集合规则只对本人开放，所以这里永远查自己的行，
 * 页面上显示的也只是「我收藏了没有」，不做全站收藏计数（聚合口径另议）。
 *
 * 写入面：ownerId 由服务端钩子（pb_hooks/modfavorites.pb.js）按登录身份覆盖，
 * 这里传的值只是占位；作品不可收藏时服务端 400。
 */
interface FavoriteRecord {
  id: string;
  partId: string;
}

async function owner(expectedOwnerId?: string) {
  if (!(await remoteBoot())) throw new Error("暂时无法连接收藏服务");
  const userId = sessionUserId();
  if (!userId) throw new Error("请先登录");
  if (expectedOwnerId && expectedOwnerId !== userId) throw new Error("登录状态已变更，请重试");
  return userId;
}

async function findFavorite(userId: string, partId: string) {
  const res = await pb()
    .collection("mod_part_favorites")
    .getList<FavoriteRecord>(1, 1, {
      filter: `ownerId=${q(userId)} && partId=${q(partId)}`,
      fields: "id,partId",
      requestKey: rk(),
    });
  return res.items[0];
}

export async function loadMyModPartFavorites(expectedOwnerId: string) {
  const userId = await owner(expectedOwnerId);
  const rows = await pb().collection("mod_part_favorites").getFullList<FavoriteRecord>({
    filter: `ownerId=${q(userId)}`,
    sort: "-created,-id",
    fields: "id,partId",
    requestKey: rk(),
  });
  if (sessionUserId() !== userId) throw new Error("登录状态已变更，请重试");
  const ids = rows.map((row) => row.partId);
  const parts = await getPublishedModPartsByIds(ids);
  if (sessionUserId() !== userId) throw new Error("登录状态已变更，请重试");
  return { ids, parts };
}

export async function isModPartFavorite(partId: string, expectedOwnerId?: string) {
  return Boolean(await findFavorite(await owner(expectedOwnerId), partId));
}

export async function setModPartFavorite(partId: string, favorite: boolean, expectedOwnerId?: string) {
  const ownerId = await owner(expectedOwnerId);
  const collection = pb().collection("mod_part_favorites");
  if (favorite) {
    try {
      await collection.create({ ownerId, partId }, { requestKey: rk() });
    } catch (error) {
      // 唯一索引撞车 = 已经收藏过，直接当成功（重复点击/多端同时点）
      if (!isUniqueConflict(error)) throw error;
    }
    return;
  }
  const existing = await findFavorite(ownerId, partId);
  if (sessionUserId() !== ownerId) throw new Error("登录状态已变更，请重试");
  if (!existing) return;
  try {
    await collection.delete(existing.id, { requestKey: rk() });
  } catch (error) {
    // 已不存在（另一端刚删）= 目标状态达成
    if ((error as { status?: number })?.status !== 404) throw error;
  }
}
