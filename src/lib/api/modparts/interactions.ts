import { pb, sessionUserId } from "../../pocketbase";
import { q, remoteBoot, rk } from "../core";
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

  return { owner, find, load };
}
