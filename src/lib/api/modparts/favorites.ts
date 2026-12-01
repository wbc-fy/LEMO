import { pb, sessionUserId } from "../../pocketbase";
import { isUniqueConflict, q, remoteBoot, rk } from "../core";
import { listModPartsPage } from "./catalog";

interface FavoriteRecord { id: string; partId: string }

async function owner() {
  if (!(await remoteBoot())) throw new Error("暂时无法连接收藏服务");
  const userId = sessionUserId();
  if (!userId) throw new Error("请先登录");
  return userId;
}

async function findFavorite(userId: string, partId: string) {
  const res = await pb().collection("mod_part_favorites").getList<FavoriteRecord>(1, 1, {
    filter: `ownerId=${q(userId)} && partId=${q(partId)}`, fields: "id,partId", requestKey: rk(),
  });
  return res.items[0];
}

export async function isModPartFavorite(partId: string) {
  return Boolean(await findFavorite(await owner(), partId));
}

export async function setModPartFavorite(partId: string, favorite: boolean) {
  const ownerId = await owner();
  const collection = pb().collection("mod_part_favorites");
  if (favorite) {
    try {
      await collection.create({ ownerId, partId }, { requestKey: rk() });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
    }
  } else {
    const existing = await findFavorite(ownerId, partId);
    if (!existing) return;
    try {
      await collection.delete(existing.id, { requestKey: rk() });
    } catch (error) {
      if ((error as { status?: number })?.status !== 404) throw error;
    }
  }
}

export async function listFavoriteModParts() {
  const userId = await owner();
  const rows = await pb().collection("mod_part_favorites").getFullList<FavoriteRecord>({
    filter: `ownerId=${q(userId)}`, sort: "-created,-id", fields: "id,partId", requestKey: rk(),
  });
  const batches = [];
  for (let offset = 0; offset < rows.length; offset += 50) {
    const partIds = rows.slice(offset, offset + 50).map((row) => row.partId);
    batches.push(await listModPartsPage({ partIds, perPage: 50, strict: true }));
  }
  const byId = new Map(batches.flatMap((batch) => batch.parts).map((part) => [part.id, part]));
  const items = rows.flatMap((row) => {
    const part = byId.get(row.partId);
    return part ? [part] : [];
  });
  return { items, unavailableCount: rows.length - items.length };
}
