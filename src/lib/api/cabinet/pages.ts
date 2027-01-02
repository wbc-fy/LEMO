import { matches } from "@lemo/cabinet/browse";
import { modelFilters } from "@lemo/cabinet/filters";
import { sharedAccount } from "../core/site-routing";
import { filteredPage, cabinetPage, type CabinetPage } from "../../cabinetPage";
export type { CabinetPage } from "../../cabinetPage";
import { apiConfig } from "../../config";
import type { CollectionSet, OwnedModel, VirtualCollectible } from "../../types";
import { demoLocal, remoteBoot } from "../core";
import { mapOwned, mapVirtual, mapSet, mapRows } from "./mapper";
import type { CabinetPageQuery } from "./filters";
import { modelPage, virtualPage, setPage } from "./repository";
import { getOwnedModels, getVirtualCollectibles, getCollectionSets } from "./queries";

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
    if (sharedAccount) {
      const filters = modelFilters(query);
      if (query.q?.trim() || filters.status || filters.statuses.length || filters.tags.length || filters.brands.length)
        return await filteredPage(page, perPage,
          (batch, size) => modelPage(ownerId, batch, size, query, false, publicOnly), mapOwned,
          item => (!filters.status || filters.status === item.status) && matches(item, filters, query.q ?? "", false));
    }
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
    const term = query.q?.trim().toLowerCase();
    if (sharedAccount && term)
      return await filteredPage(page, perPage,
        (batch, size) => virtualPage(ownerId, batch, size, query, publicOnly), mapVirtual,
        item => item.modelName.toLowerCase().includes(term));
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
    const term = query.q?.trim().toLowerCase();
    if (sharedAccount && term)
      return await filteredPage(page, perPage,
        (batch, size) => setPage(ownerHandle, batch, size, query), mapSet,
        item => [item.title, item.subtitle].some(value => value?.toLowerCase().includes(term)));
    const res = await setPage(ownerHandle, page, perPage, query);
    const items = mapRows(res.items, mapSet);
    return cabinetPage(items, res.page, res.perPage, res.totalItems);
  } catch {
    throw Error("展柜加载失败，请重试");
  }
}
