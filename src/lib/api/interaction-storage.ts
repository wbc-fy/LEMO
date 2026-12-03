import { storageKeys } from "../config";
import { storageGet, storageSet } from "../utils";

export type InteractionKind = "like" | "fav";
const stateKeys = { like: storageKeys.likedPosts, fav: storageKeys.favoritedPosts };

function scopedKey(key: string, ownerId: string | null): string {
  return ownerId ? `${key}:user:${ownerId}` : `${key}:guest`;
}

export function readInteractionIds(kind: InteractionKind, ownerId: string | null): string[] {
  const ids = storageGet<unknown>(scopedKey(stateKeys[kind], ownerId), []);
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

export function writeInteractionIds(kind: InteractionKind, ownerId: string | null, ids: string[]): boolean {
  return storageSet(scopedKey(stateKeys[kind], ownerId), ids);
}

function pendingKey(ownerId: string, kind: InteractionKind): string {
  return scopedKey(`${storageKeys.interactionPending}:${kind}`, ownerId);
}

export function readPendingInteractions(ownerId: string, kind: InteractionKind): Record<string, boolean> {
  const data = storageGet<unknown>(pendingKey(ownerId, kind), null);
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  return Object.fromEntries(Object.entries(data).filter(([, active]) => typeof active === "boolean"));
}

export function queueInteraction(ownerId: string, kind: InteractionKind, postId: string, active: boolean): boolean {
  const pending = readPendingInteractions(ownerId, kind);
  return storageSet(pendingKey(ownerId, kind), { ...pending, [postId]: active });
}

export function completeInteraction(ownerId: string, kind: InteractionKind, postId: string, active: boolean): void {
  const pending = readPendingInteractions(ownerId, kind);
  if (pending[postId] !== active) return;
  delete pending[postId];
  storageSet(pendingKey(ownerId, kind), pending);
}
