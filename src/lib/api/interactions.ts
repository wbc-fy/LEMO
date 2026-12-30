import { toolsOnly } from "./core/site-routing";
/**
 * 互动域（数据访问层拆分模块 8/8）—— 点赞 / 收藏（小红书式星标）。
 * 模式详见 ./index.ts 总纲；本域特有：本地优先 + 写穿，读为同步（列表渲染
 * 即时反馈），写穿异步失败静默。
 * 分工说明：本文件 = 存储与写穿（四个函数必须同文件，lib/interactions.ts
 * 对本包只有单一 import 边）；lib/interactions.ts = 事件广播与 hook。
 */
import { INTERACTION_EVENT, internationalEdition, isPublicationId } from "../config";
import { sessionUserId } from "../pocketbase";
import { completeInteraction, queueInteraction, readInteractionIds, readPendingInteractions, writeInteractionIds, type InteractionKind } from "./interaction-storage";
import type { CoverStyle } from "../types";
import { storageSet } from "../utils";
import { refreshInteractionIds } from "./core/interaction-sync";
import { listRows, mapUserRow, q, remoteBoot, rowByLegacyId, syncSessionInteraction } from "./core";

/* ---------- 互动（点赞 —— 本地优先 + 写穿） ---------- */

// 展示计数只活在当前账号的页面会话中，写队列按账号、互动类型和帖子隔离。
let viewCounts: {
  ownerId: string | null;
  base: Map<string, number>;
  delta: Map<string, number>;
} | undefined;
const writeChains = new Map<string, Promise<void>>();
export const POST_LIKE_COUNT_CHANGE = "lemo:post-like-count";

function countsFor(ownerId: string | null) {
  if (viewCounts?.ownerId !== ownerId) {
    viewCounts = { ownerId, base: new Map(), delta: new Map() };
  }
  return viewCounts;
}

function countKey(ownerId: string | null, postId: string): string {
  return JSON.stringify([ownerId, postId]);
}

export function getLikedPostIds(): string[] {
  return readInteractionIds("like", sessionUserId());
}

/** 服务端计数已包含确认的点赞，展示时只叠加尚未确认的本账号操作。 */
export function getLikeCount(postId: string, fallback: number): number {
  const counts = countsFor(sessionUserId());
  return Math.max(0, (counts.base.get(postId) ?? fallback) + (counts.delta.get(postId) ?? 0));
}

/** 同账号其他标签页收到服务端计数后撤掉旧基线；本页未完成的操作继续优先。 */
export function applyPostLikeCountChange(raw: string | null): void {
  if (!raw) return;
  try {
    const change = JSON.parse(raw);
    const ownerId = sessionUserId();
    if (!ownerId || change?.ownerId !== ownerId || typeof change.postId !== "string") return;
    if (Object.hasOwn(readPendingInteractions(ownerId, "like"), change.postId)) return;
    const counts = countsFor(ownerId);
    if (typeof change.count === "number") counts.base.set(change.postId, change.count);
    else counts.base.delete(change.postId);
    counts.delta.delete(change.postId);
  } catch { /* 浏览器存储里的旧通知可以忽略 */ }
}

function toggleInteraction(kind: InteractionKind, postId: string): boolean {
  if (internationalEdition && isPublicationId(postId)) return false;
  const ownerId = sessionUserId();
  const ids = readInteractionIds(kind, ownerId);
  const active = !ids.includes(postId);
  if (toolsOnly && kind === "like" && active) return false;
  writeInteractionIds(kind, ownerId, active ? [...ids, postId] : ids.filter((id) => id !== postId));

  const counts = countsFor(ownerId);
  if (kind === "like") {
    counts.delta.set(postId, (counts.delta.get(postId) ?? 0) + (active ? 1 : -1));
  }
  if (!ownerId) return active;

  queueInteraction(ownerId, kind, postId, active);
  queueSync(kind, postId, active, ownerId);
  return active;
}

function queueSync(kind: InteractionKind, postId: string, active: boolean, ownerId: string, onConfirmed?: () => void): Promise<void> {
  const counts = countsFor(ownerId);
  const chainKey = kind + countKey(ownerId, postId);
  const previous = writeChains.get(chainKey) ?? Promise.resolve();
  const task = previous.then(async () => {
    if (writeChains.get(chainKey) !== task) return;
    const ok = await syncSessionInteraction(kind, postId, active, ownerId);
    if (!ok || sessionUserId() !== ownerId || writeChains.get(chainKey) !== task) return;
    onConfirmed?.();
    if (kind === "fav") {
      window.dispatchEvent(new Event(INTERACTION_EVENT));
      return;
    }
    const row = await rowByLegacyId("posts", postId).catch(() => null);
    if (sessionUserId() !== ownerId || writeChains.get(chainKey) !== task || viewCounts !== counts) return;
    if (row && typeof row.likes === "number") {
      counts.base.set(postId, row.likes);
      counts.delta.delete(postId);
      window.dispatchEvent(new Event(INTERACTION_EVENT));
      storageSet(POST_LIKE_COUNT_CHANGE, { ownerId, postId, count: row.likes });
    } else if (onConfirmed) {
      storageSet(POST_LIKE_COUNT_CHANGE, { ownerId, postId, count: null });
    }
  });
  writeChains.set(chainKey, task);
  void task.finally(() => {
    if (writeChains.get(chainKey) === task) writeChains.delete(chainKey);
  });
  return task;
}

/** 管理列表明确移除收藏，避免另一个标签页已取消时再次添加。 */
export function removePostFavorite(postId: string, expectedOwner: string | null): void {
  if (internationalEdition && isPublicationId(postId)) throw new Error("此功能目前还不被支持");
  const ownerId = sessionUserId();
  if (ownerId !== expectedOwner) throw new Error("登录状态已变化");
  const ids = readInteractionIds("fav", ownerId);
  if (!ids.includes(postId)) {
    window.dispatchEvent(new Event(INTERACTION_EVENT));
    return;
  }
  if (!writeInteractionIds("fav", ownerId, ids.filter((id) => id !== postId))) throw new Error("本机收藏写入失败");
  if (ownerId) {
    if (!queueInteraction(ownerId, "fav", postId, false)) {
      writeInteractionIds("fav", ownerId, ids);
      throw new Error("本机收藏同步队列写入失败");
    }
    queueSync("fav", postId, false, ownerId);
  }
  window.dispatchEvent(new Event(INTERACTION_EVENT));
}

export async function retryPostFavoriteSync(ownerId: string): Promise<void> {
  if (!(await remoteBoot()) || sessionUserId() !== ownerId) return;
  for (const [id, active] of Object.entries(readPendingInteractions(ownerId, "fav"))) {
    if (sessionUserId() !== ownerId) return;
    if (readPendingInteractions(ownerId, "fav")[id] === active) await queueSync("fav", id, active, ownerId);
  }
  await refreshInteractionIds(ownerId, ["fav"]);
}

/** 列表在请求期间隐藏条目。收到成功后才提交本机状态，失败时原状态仍在。 */
export async function removePostLike(postId: string, expectedOwner: string | null): Promise<boolean> {
  if (internationalEdition && isPublicationId(postId)) return false;
  const ownerId = sessionUserId();
  if (ownerId !== expectedOwner) return false;
  const commit = () => {
    const ids = readInteractionIds("like", ownerId);
    if (!writeInteractionIds("like", ownerId, ids.filter((id) => id !== postId))) return false;
    if (!ownerId && ids.includes(postId)) {
      const counts = countsFor(ownerId);
      counts.delta.set(postId, (counts.delta.get(postId) ?? 0) - 1);
    }
    window.dispatchEvent(new Event(INTERACTION_EVENT));
    return true;
  };
  if (!ownerId) return commit();
  let confirmed = false;
  await queueSync("like", postId, false, ownerId, () => {
    // 同一帖子的新操作会替代队列中的旧操作。仅在这次取消仍有效时提交。
    completeInteraction(ownerId, "like", postId, true);
    const counts = countsFor(ownerId);
    counts.base.delete(postId);
    counts.delta.delete(postId);
    commit();
    confirmed = true;
  });
  return confirmed;
}

export function toggleLikePost(postId: string): boolean {
  return toggleInteraction("like", postId);
}

export function getFavoritedPostIds(): string[] {
  return readInteractionIds("fav", sessionUserId());
}

export function toggleFavoritePost(postId: string): boolean {
  return toggleInteraction("fav", postId);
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
  if (internationalEdition && isPublicationId(postId)) return [];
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
