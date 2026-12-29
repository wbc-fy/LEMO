import { apiConfig } from "../../config";
import type { CollectionSet, OwnedModel, VirtualCollectible } from "../../types";
import { demoLocal, remoteBoot } from "../core";
import { mapOwned, mapVirtual, mapSet, mapRows } from "./mapper";
import type { CabinetPageQuery } from "./filters";
import { modelPage, virtualPage, setPage } from "./repository";
import { getOwnedModels, getVirtualCollectibles, getCollectionSets } from "./queries";

/** R-10：公开展柜分页（服务端 getList；离线/本地演示保留原全量合并语义）。 */
export type CabinetPage<T> = {
  items: T[];
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
  paged: boolean;
};

function cabinetPage<T>(items: T[], page: number, perPage: number, totalItems: number): CabinetPage<T> {
  return {
    items,
    page,
    perPage,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / perPage)),
    paged: true,
  };
}

/**
 * R-10 后续：实体藏品分页（服务端 filter + sort）。
 * `query` 缺省 = 原行为（ownerId + 录入时间降序），老调用点零改动。
 */
export async function getOwnedModelsPage(
  ownerId: string,
  page = 1,
  perPage = 24,
  query: CabinetPageQuery = {},
  publicOnly = false
): Promise<CabinetPage<OwnedModel>> {
  const remote = await remoteBoot();
  if (!remote && apiConfig.backend !== "mock" && !demoLocal()) throw Error("无法连接展柜");
  if (!remote || demoLocal()) {
    const all = await getOwnedModels(ownerId);
    return { items: all, page: 1, perPage: all.length || perPage, totalItems: all.length, totalPages: 1, paged: false };
  }
  try {
    const list = (legacy: boolean) => modelPage(ownerId, page, perPage, query, legacy, publicOnly);
    const res = await list(false).catch(error => {
      if (error?.status !== 400 || !(query.tags?.length || query.q?.trim())) throw error;
      return list(true);
    });
    const items = mapRows(res.items, mapOwned);
    return cabinetPage(items, res.page, res.perPage, res.totalItems);
  } catch {
    throw Error("展柜加载失败，请重试");
  }
}

/** R-10 后续：虚拟收藏分页（服务端关键词 + 白名单排序） */
export async function getVirtualCollectiblesPage(
  ownerId: string,
  page = 1,
  perPage = 12,
  query: CabinetPageQuery = {},
  publicOnly = false
): Promise<CabinetPage<VirtualCollectible>> {
  const remote = await remoteBoot();
  if (!remote && apiConfig.backend !== "mock" && !demoLocal()) throw Error("无法连接展柜");
  if (!remote || demoLocal()) {
    const all = await getVirtualCollectibles(ownerId);
    return { items: all, page: 1, perPage: all.length || perPage, totalItems: all.length, totalPages: 1, paged: false };
  }
  try {
    const res = await virtualPage(ownerId, page, perPage, query, publicOnly);
    const items = mapRows(res.items, mapVirtual);
    return cabinetPage(items, res.page, res.perPage, res.totalItems);
  } catch {
    throw Error("展柜加载失败，请重试");
  }
}

/** R-10 后续：收藏集分页（服务端关键词；排序恒 -created,id） */
export async function getCollectionSetsPage(
  ownerHandle: string,
  page = 1,
  perPage = 12,
  query: CabinetPageQuery = {}
): Promise<CabinetPage<CollectionSet>> {
  const remote = await remoteBoot();
  if (!remote && apiConfig.backend !== "mock" && !demoLocal()) throw Error("无法连接展柜");
  if (!remote || demoLocal()) {
    const all = await getCollectionSets(ownerHandle);
    const items = all.filter(s => s.isPublic);
    return { items, page: 1, perPage: all.length || perPage, totalItems: items.length, totalPages: 1, paged: false };
  }
  try {
    const res = await setPage(ownerHandle, page, perPage, query);
    const items = mapRows(res.items, mapSet);
    return cabinetPage(items, res.page, res.perPage, res.totalItems);
  } catch {
    throw Error("展柜加载失败，请重试");
  }
}
