import { requirePhone } from "@/lib/phoneGate";
import { pb, sessionUserId } from "../../pocketbase";
import { isUniqueConflict, rk } from "../core";
import { partInteractions } from "./interactions";
import { storageSet } from "../../utils";

/**
 * 改件点赞（2026-12-03，概念图 05 底栏的 ♡）。
 *
 * 数据面：`mod_part_likes`（迁移 1797300000），规则只对本人开放，所以：
 * - 「我赞过没有」= 查自己那一行；
 * - 总赞数读取作品的 likeCount，互动表只提供本人状态。
 *
 * 离线/未登录一律抛错，由 UI 给登录入口或提示（不伪造本地计数）。
 */
const likeChangeEvent = "lemo:mod-part-like";
type LikeChange = { ownerId: string; partId: string };

function notifyModPartLike(ownerId: string, partId: string) {
  if (typeof window === "undefined") return;
  const change = { ownerId, partId };
  window.dispatchEvent(new CustomEvent(likeChangeEvent, { detail: change }));
  // storage 事件只通知其他标签页。
  storageSet(likeChangeEvent, { ...change, key: rk() });
}

export function subscribeModPartLikes(ownerId: string, refresh: (partId: string) => void) {
  const onChange = (change: Partial<LikeChange> | null) => {
    if (change?.ownerId === ownerId && typeof change.partId === "string") refresh(change.partId);
  };
  const onLocal = (event: Event) => onChange((event as CustomEvent<LikeChange>).detail);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== likeChangeEvent || !event.newValue) return;
    try { onChange(JSON.parse(event.newValue)); } catch { /* 无效的本机通知不影响当前列表 */ }
  };
  window.addEventListener(likeChangeEvent, onLocal);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(likeChangeEvent, onLocal);
    window.removeEventListener("storage", onStorage);
  };
}

export async function readModPartLikeCount(partId: string) {
  const row = await pb().collection("mod_parts").getOne<{ likeCount?: number }>(partId, { fields: "likeCount", requestKey: rk() });
  return row.likeCount ?? 0;
}

const { owner, find: findLike, load } = partInteractions("mod_part_likes");

export const loadMyModPartLikes = load;

export async function isModPartLiked(partId: string, expectedOwnerId?: string) {
  return Boolean(await findLike(await owner(expectedOwnerId), partId));
}

export async function setModPartLiked(partId: string, liked: boolean, expectedOwnerId?: string) {
  const ownerId = await owner(expectedOwnerId);
  const collection = pb().collection("mod_part_likes");
  if (liked) {
    try {
      await requirePhone();
      await collection.create({ ownerId, partId }, { requestKey: rk() });
    } catch (error) {
      // 唯一索引撞车 = 已经赞过，当成功
      if (!isUniqueConflict(error)) throw error;
    }
    notifyModPartLike(ownerId, partId);
    return;
  }
  const existing = await findLike(ownerId, partId);
  if (sessionUserId() !== ownerId) throw new Error("登录状态已变更，请重试");
  if (existing) {
    try {
      await collection.delete(existing.id, { requestKey: rk() });
    } catch (error) {
      if ((error as { status?: number })?.status !== 404) throw error;
    }
  }
  notifyModPartLike(ownerId, partId);
}
