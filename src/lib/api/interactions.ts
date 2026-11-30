/**
 * 互动域（数据访问层拆分模块 8/8）—— 点赞 / 收藏（小红书式星标）。
 * 模式详见 ./index.ts 总纲；本域特有：本地优先 + 写穿，读为同步（列表渲染
 * 即时反馈），写穿异步失败静默。
 * 分工说明：本文件 = 存储与写穿（四个函数必须同文件，lib/interactions.ts
 * 对本包只有单一 import 边）；lib/interactions.ts = 事件广播与 hook。
 */
import { INTERACTION_EVENT } from "../config";
import { sessionUserId } from "../pocketbase";
import { queueInteraction, readInteractionIds, writeInteractionIds, type InteractionKind } from "./interaction-storage";
import type { CoverStyle } from "../types";
import { listRows, mapUserRow, q, remoteBoot, rowByLegacyId, syncSessionInteraction } from "./core";

/* ---------- 互动（点赞 —— 本地优先 + 写穿） ---------- */

// 展示计数只活在当前账号的页面会话中，写队列按账号、互动类型和帖子隔离。
let viewCounts: {
  ownerId: string | null;
  base: Map<string, number>;
  delta: Map<string, number>;
} | undefined;
const writeChains = new Map<string, Promise<void>>();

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

function toggleInteraction(kind: InteractionKind, postId: string): boolean {
  const ownerId = sessionUserId();
  const ids = readInteractionIds(kind, ownerId);
  const active = !ids.includes(postId);
  writeInteractionIds(kind, ownerId, active ? [...ids, postId] : ids.filter((id) => id !== postId));

  const counts = countsFor(ownerId);
  if (kind === "like") {
    counts.delta.set(postId, (counts.delta.get(postId) ?? 0) + (active ? 1 : -1));
  }
  if (!ownerId) return active;

  queueInteraction(ownerId, kind, postId, active);
  const chainKey = kind + countKey(ownerId, postId);
  const previous = writeChains.get(chainKey) ?? Promise.resolve();
  const task = previous.then(async () => {
    if (writeChains.get(chainKey) !== task) return;
    const ok = await syncSessionInteraction(kind, postId, active, ownerId);
    if (!ok || kind !== "like" || sessionUserId() !== ownerId || writeChains.get(chainKey) !== task) return;
    const row = await rowByLegacyId("posts", postId).catch(() => null);
    if (sessionUserId() !== ownerId || writeChains.get(chainKey) !== task || viewCounts !== counts) return;
    if (row && typeof row.likes === "number") {
      counts.base.set(postId, row.likes);
      counts.delta.delete(postId);
      window.dispatchEvent(new Event(INTERACTION_EVENT));
    }
  });
  writeChains.set(chainKey, task);
  void task.finally(() => {
    if (writeChains.get(chainKey) === task) writeChains.delete(chainKey);
  });
  return active;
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
