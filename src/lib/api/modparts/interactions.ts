import { pb, sessionUserId } from "../../pocketbase";
import { isUniqueConflict, q, remoteBoot, rk } from "../core";
import { getPublishedModPartsByIds } from "./catalog";

export function partInteractions(collection: "mod_part_likes" | "mod_part_favorites") {
  const label = collection === "mod_part_likes" ? "点赞" : "收藏";
  interface InteractionRecord {
    id: string;
    partId: string;
  }

  async function owner(expectedOwnerId?: string) {
    if (!(await remoteBoot())) throw new Error("暂时无法连接" + label + "服务");
    const userId = sessionUserId();
    if (!userId) throw new Error("请先登录");
    if (expectedOwnerId && expectedOwnerId !== userId) throw new Error("登录状态已变更，请重试");
    return userId;
  }

  async function find(userId: string, partId: string) {
    const res = await pb()
      .collection(collection)
      .getList<InteractionRecord>(1, 1, {
        filter: `ownerId=${q(userId)} && partId=${q(partId)}`,
        fields: "id,partId",
        requestKey: rk(),
      });
    return res.items[0];
  }

  async function load(expectedOwnerId: string) {
    const userId = await owner(expectedOwnerId);
    const rows = await pb().collection(collection).getFullList<InteractionRecord>({
      filter: `ownerId=${q(userId)}`,
      sort: "-created,-id",
      fields: "id,partId",
      requestKey: rk(),
    });
    if (sessionUserId() !== userId) throw new Error("登录状态已变更，请重试");
    const ids = rows.map((row) => row.partId);
    const items = await getPublishedModPartsByIds(ids);
    if (sessionUserId() !== userId) throw new Error("登录状态已变更，请重试");
    return { ids, items };
  }

  async function set(partId: string, active: boolean, expected?: string, beforeCreate?: () => Promise<unknown>) {
    const ownerId = await owner(expected);
    const check = () => {
      if (sessionUserId() !== ownerId) throw new Error("登录状态已变更，请重试");
    };
    const target = pb().collection(collection);
    if (active) {
      if (beforeCreate) await beforeCreate();
      check();
      try {
        await target.create({ ownerId, partId }, { requestKey: rk() });
      } catch (error) {
        if (!isUniqueConflict(error)) throw error;
      }
    } else {
      const row = await find(ownerId, partId);
      check();
      if (row) {
        try {
          await target.delete(row.id, { requestKey: rk() });
        } catch (error) {
          if ((error as { status?: number })?.status !== 404) throw error;
        }
      }
    }
    check();
    return ownerId;
  }

  return { owner, find, load, set };
}
