/**
 * 互动域（数据访问层拆分模块 8/8）—— 点赞 / 收藏（小红书式星标）。
 * 模式详见 ./index.ts 总纲；本域特有：本地优先 + 写穿，读为同步（列表渲染
 * 即时反馈），写穿异步失败静默。
 * 分工说明：本文件 = 存储与写穿（四个函数必须同文件，lib/interactions.ts
 * 对本包只有单一 import 边）；lib/interactions.ts = 事件广播与 hook。
 */
import { INTERACTION_EVENT, storageKeys } from "../config";
import { storageGet, storageSet } from "../utils";
import type { CoverStyle } from "../types";
import { listRows, mapUserRow, q, remoteBoot, rowByLegacyId, syncInteraction } from "./core";

/* ---------- 互动（点赞 —— 本地优先 + 写穿） ---------- */

/* 点赞计数三件套（会话内存，不落盘：刷新后服务端数据已含本机赞，无需持久化）：
   likeBase = 写穿成功后回拉的权威计数；likeDelta = 写穿确认前的乐观增量；
   likeSeq/likeChain = 快速连点防护（只有最后一次 toggle 的回拉落地，
   写穿按帖串行防 create/delete 网络乱序导致行状态与本地状态相反） */
const likeBase = new Map<string, number>();
const likeDelta = new Map<string, number>();
const likeSeq = new Map<string, number>();
const likeChain = new Map<string, Promise<void>>();

/** 读取点赞记录（本地缓存；启动时已从服务器合并其他设备的记录） */
export function getLikedPostIds(): string[] {
  return storageGet<string[]>(storageKeys.likedPosts, []);
}

/**
 * 点赞展示数 = 权威基线 + 未确认乐观增量。
 * 服务端 posts.likes 已含本机赞（interactions.pb.js 原子 ±1 落库），
 * 禁止按 liked 状态无条件 +1——刷新后数据已含赞再加即双重计数
 * （2026-11-20 帖内外点赞数不一致根因①）。
 */
export function getLikeCount(postId: string, fallback: number): number {
  const base = likeBase.get(postId) ?? fallback;
  return Math.max(0, base + (likeDelta.get(postId) ?? 0));
}

/** 切换点赞状态，返回切换后是否已赞 */
export function toggleLikePost(postId: string): boolean {
  const liked = getLikedPostIds();
  const isLiked = liked.includes(postId);
  const next = isLiked ? liked.filter((id) => id !== postId) : [...liked, postId];
  storageSet(storageKeys.likedPosts, next);
  likeDelta.set(postId, (likeDelta.get(postId) ?? 0) + (isLiked ? -1 : 1));
  const seq = (likeSeq.get(postId) ?? 0) + 1;
  likeSeq.set(postId, seq);
  const prev = likeChain.get(postId) ?? Promise.resolve();
  const task = prev.then(async () => {
    if (!(await remoteBoot())) return; // 离线：保留乐观增量（本地数据不含本次赞）
    const ok = await syncInteraction("like", postId, !isLiked);
    if (!ok || likeSeq.get(postId) !== seq) return; // 写穿失败保留乐观增量；已有更新 toggle 则本次回拉过期
    const row = await rowByLegacyId("posts", postId);
    if (likeSeq.get(postId) !== seq) return;
    if (row && typeof row.likes === "number") {
      likeBase.set(postId, row.likes);
      likeDelta.delete(postId);
      window.dispatchEvent(new Event(INTERACTION_EVENT));
    }
  });
  likeChain.set(postId, task);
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

/* ---------- 赞者列表（2026-11-24 B站详情页双 tab 批） ----------
   user_interactions 读规则本就公开（1792343522 只收紧写删），like 行可直接
   guest 读（生产 200 实锤）；fav 行公开属既有教义不动。作者富化走 users
   in-filter 批查（overlayAuthors 先例），查无此人回落匿名不丢行。 */

export interface PostLiker {
  id: string;
  name: string;
  handle?: string;
  avatar?: CoverStyle;
  time: string;
}

export async function getPostLikers(postId: string): Promise<PostLiker[]> {
  if (!(await remoteBoot())) return [];
  try {
    const rows = await listRows("user_interactions", `kind="like" && postId=${q(postId)}`, "-created");
    const ids = [...new Set(rows.map((r) => String(r.ownerId ?? "")).filter(Boolean))];
    const users = ids.length
      ? await listRows("users", `(${ids.map((id) => `id=${q(id)}`).join(" || ")})`)
      : [];
    const byId = new Map(users.map((u) => [String(u.id), mapUserRow(u)]));
    return rows.map((r) => {
      const u = byId.get(String(r.ownerId ?? ""));
      return {
        id: String(r.id),
        name: u?.name || u?.handle || "匿名用户",
        handle: u?.handle,
        avatar: u?.avatar,
        time: String(r.created ?? ""),
      };
    });
  } catch {
    return [];
  }
}
