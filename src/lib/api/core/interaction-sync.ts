import { toolsOnly } from "./site-routing";
import type { InteractionKind } from "../interaction-storage";
import { pb, sessionUserId } from "../../pocketbase";
import { isUniqueConflict, q, rk } from "./records";
import type { Row } from "./records";
import { completeInteraction, readInteractionIds, readPendingInteractions, writeInteractionIds } from "../interaction-storage";
import { INTERACTION_EVENT, internationalEdition, isPublicationId } from "../../config";

/** 互动写穿按发起时的账号鉴权，换号后留在原账号待同步。 */
export async function syncInteraction(kind: InteractionKind, postId: string, active: boolean, ownerId: string): Promise<boolean> {
  if (sessionUserId() !== ownerId) return false;
  if (toolsOnly && kind === "like" && active) return false;
  if (internationalEdition && isPublicationId(postId)) return false;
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
let favoriteReadFailureOwner: string | null = null;

export function hasFavoriteReadFailure(ownerId: string): boolean {
  return favoriteReadFailureOwner === ownerId;
}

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
export async function refreshInteractionIds(ownerId: string, kinds: readonly InteractionKind[]): Promise<boolean> {
  if (sessionUserId() !== ownerId) return false;
  const before = kinds.map((kind) => ({
    ids: new Set(readInteractionIds(kind, ownerId)),
    pending: readPendingInteractions(ownerId, kind),
  }));
  try {
    const rows = await pb().collection("user_interactions").getFullList<Row>({
      filter: `ownerId=${q(ownerId)}`,
      sort: "created,id",
      fields: "id,kind,postId",
      requestKey: rk(),
    });
    if (sessionUserId() !== ownerId) return false;
    for (const [index, kind] of kinds.entries()) {
      const ids = new Set(rows.flatMap((r) => r.kind === kind && typeof r.postId === "string" ? [r.postId] : []));
      for (const [id, active] of Object.entries(before[index].pending)) {
        if (active) ids.add(id);
        else ids.delete(id);
      }
      // 保留查询期间已经在本机生效的操作，包括刚确认后退出待同步队列的变更。
      const current = new Set(readInteractionIds(kind, ownerId));
      for (const id of before[index].ids) if (!current.has(id)) ids.delete(id);
      for (const id of current) if (!before[index].ids.has(id)) ids.add(id);
      for (const [id, active] of Object.entries(readPendingInteractions(ownerId, kind))) {
        if (active) ids.add(id);
        else ids.delete(id);
      }
      writeInteractionIds(kind, ownerId, [...ids]);
    }
    if (kinds.includes("fav")) favoriteReadFailureOwner = null;
    return true;
  } catch {
    // 拉取失败保留本账号的本地副本。
    if (sessionUserId() === ownerId && kinds.includes("fav")) favoriteReadFailureOwner = ownerId;
    return false;
  } finally {
    if (sessionUserId() === ownerId) window.dispatchEvent(new Event(INTERACTION_EVENT));
  }
}

async function reconcileInteractions(ownerId: string): Promise<void> {
  const kinds = ["like", "fav"] as const;
  await refreshInteractionIds(ownerId, kinds);
  for (const kind of kinds) {
    for (const [id, active] of Object.entries(readPendingInteractions(ownerId, kind))) {
      if (sessionUserId() !== ownerId) return;
      if (readPendingInteractions(ownerId, kind)[id] === active) {
        await syncInteraction(kind, id, active, ownerId);
      }
    }
  }
}
