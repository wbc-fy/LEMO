import type { InteractionKind } from "../interaction-storage";
import { pb, sessionUserId } from "../../pocketbase";
import { isUniqueConflict, listRows, q, rk } from "./records";
import type { Row } from "./records";
import { completeInteraction, readPendingInteractions, writeInteractionIds } from "../interaction-storage";
import { INTERACTION_EVENT } from "../../config";

/** 互动写穿按发起时的账号鉴权，换号后留在原账号待同步。 */
export async function syncInteraction(kind: InteractionKind, postId: string, active: boolean, ownerId: string): Promise<boolean> {
  if (sessionUserId() !== ownerId) return false;
  const client = pb();
  const options = { headers: { Authorization: client.authStore.token }, requestKey: rk() };
  const filter = `ownerId=${q(ownerId)} && kind=${q(kind)} && postId=${q(postId)}`;
  try {
    const collection = client.collection("user_interactions");
    const existing = await collection.getFirstListItem<Row & { id: string }>(filter, options).catch((err: unknown) => {
      if ((err as { status?: number })?.status === 404) return null;
      throw err;
    });
    if (sessionUserId() !== ownerId) return false;
    if (active && !existing) {
      await collection.create({ ownerId, kind, postId }, options).catch((err: unknown) => {
        if (!isUniqueConflict(err)) throw err;
      });
    } else if (!active && existing) {
      await collection.delete(existing.id, options).catch((err: unknown) => {
        if ((err as { status?: number })?.status !== 404) throw err;
      });
    }
    completeInteraction(ownerId, kind, postId, active);
    return true;
  } catch {
    return false;
  }
}

let observedInteractionSession = false;

export let interactionSession: { ownerId: string | null; ready: Promise<void> } | undefined;

/** 登录和换号时按当前账号加载，公开数据的服务端调用不建立订阅。 */
export function observeInteractionSession(): Promise<void> {
  const refresh = () => {
    const ownerId = sessionUserId();
    if (interactionSession?.ownerId === ownerId) return;
    interactionSession = { ownerId, ready: ownerId ? reconcileInteractions(ownerId) : Promise.resolve() };
    window.dispatchEvent(new Event(INTERACTION_EVENT));
  };
  if (!observedInteractionSession) {
    pb().authStore.onChange(refresh);
    observedInteractionSession = true;
  }
  refresh();
  return interactionSession?.ready ?? Promise.resolve();
}

/** 服务端账号真值与本账号待同步意图合并，取消操作也保留到确认。 */
async function reconcileInteractions(ownerId: string): Promise<void> {
  const kinds = ["like", "fav"] as const;
  try {
    const rows = await listRows("user_interactions", `ownerId=${q(ownerId)}`);
    if (sessionUserId() !== ownerId) return;
    for (const kind of kinds) {
      const ids = new Set(rows.flatMap((r) => r.kind === kind && typeof r.postId === "string" ? [r.postId] : []));
      for (const [id, active] of Object.entries(readPendingInteractions(ownerId, kind))) {
        if (active) ids.add(id);
        else ids.delete(id);
      }
      writeInteractionIds(kind, ownerId, [...ids]);
    }
    window.dispatchEvent(new Event(INTERACTION_EVENT));
  } catch { /* 拉取失败保留本账号的本地副本 */ }
  for (const kind of kinds) {
    for (const [id, active] of Object.entries(readPendingInteractions(ownerId, kind))) {
      if (sessionUserId() !== ownerId) return;
      if (readPendingInteractions(ownerId, kind)[id] === active) {
        await syncInteraction(kind, id, active, ownerId);
      }
    }
  }
}
