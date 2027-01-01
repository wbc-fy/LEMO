import { partInteractions } from "./interactions";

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
const { owner, find: findFavorite, load, set } = partInteractions("mod_part_favorites");

export async function loadMyModPartFavorites(expectedOwnerId: string) {
  const { ids, items } = await load(expectedOwnerId);
  return { ids, parts: items };
}

export async function isModPartFavorite(partId: string, expectedOwnerId?: string) {
  return Boolean(await findFavorite(await owner(expectedOwnerId), partId));
}

export async function setModPartFavorite(partId: string, favorite: boolean, expectedOwnerId?: string) {
  await set(partId, favorite, expectedOwnerId);
}
