/**
 * 互动域（数据访问层拆分模块 8/8）—— 点赞 / 收藏（小红书式星标）。
 * 模式详见 ./index.ts 总纲；本域特有：本地优先 + 写穿，读为同步（列表渲染
 * 即时反馈），写穿异步失败静默。
 * 分工说明：本文件 = 存储与写穿（四个函数必须同文件，lib/interactions.ts
 * 对本包只有单一 import 边）；lib/interactions.ts = 事件广播与 hook。
 */
import { storageKeys } from "../config";
import { storageGet, storageSet } from "../utils";
import { remoteBoot, syncInteraction } from "./core";

/* ---------- 互动（点赞 —— 本地优先 + 写穿） ---------- */

/** 读取点赞记录（本地缓存；启动时已从服务器合并其他设备的记录） */
export function getLikedPostIds(): string[] {
  return storageGet<string[]>(storageKeys.likedPosts, []);
}

/** 切换点赞状态，返回切换后是否已赞 */
export function toggleLikePost(postId: string): boolean {
  const liked = getLikedPostIds();
  const isLiked = liked.includes(postId);
  const next = isLiked ? liked.filter((id) => id !== postId) : [...liked, postId];
  storageSet(storageKeys.likedPosts, next);
  void (async () => {
    if (await remoteBoot()) await syncInteraction("like", postId, !isLiked);
  })();
  return !isLiked;
}

/* ---------- 互动（收藏 —— 小红书式星标收藏） ---------- */

/** 读取收藏记录（本地缓存；启动时已从服务器合并） */
export function getFavoritedPostIds(): string[] {
  return storageGet<string[]>(storageKeys.favoritedPosts, []);
}

/** 切换收藏状态，返回切换后是否已收藏 */
export function toggleFavoritePost(postId: string): boolean {
  const favs = getFavoritedPostIds();
  const isFav = favs.includes(postId);
  const next = isFav ? favs.filter((id) => id !== postId) : [...favs, postId];
  storageSet(storageKeys.favoritedPosts, next);
  void (async () => {
    if (await remoteBoot()) await syncInteraction("fav", postId, !isFav);
  })();
  return !isFav;
}
