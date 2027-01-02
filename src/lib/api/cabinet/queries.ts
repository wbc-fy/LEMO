import { cabinetPublic, siteRow } from "./identity";
import { sharedAccount } from "../core/site-routing";
import { findSetById, mockCollectionSets, mockVirtualCollectibles } from "../../mock/cabinet";
import { collectionSetSchema, parseRows } from "../../schemas";
import type { CollectionSet, OwnedModel, VirtualCollectible } from "../../types";
import { demoLocal, mergeById, mockReturn, remoteBoot, result, withId } from "../core";
import { listPreview } from "../core/records";
import { mapOwned, mapVirtual, mapSet, mapRows } from "./mapper";
import { localModels, localVirtual, localSets, localSet, demoModels } from "./local";
import { ownerRows, kitRows, findPublicSet } from "./repository";

/** 广场"精选收藏集"横向栏：仅公开收藏集（远程公开集；mock 内容集仅离线/本地演示垫底，批次8） */
export async function getFeaturedSets(): Promise<CollectionSet[]> {
  const remote = await remoteBoot();
  let pub: CollectionSet[] = [];
  if (remote) {
    try {
      const rows = await listPreview("collection_sets", 200, { filter: "isPublic=true", sort: "-created" }, sharedAccount ? cabinetPublic() : undefined);
      pub = parseRows(collectionSetSchema, rows.map(row => withId(siteRow(row))));
    } catch { pub = []; }
  }
  const pad = !remote || demoLocal();
  return result(mergeById(pub, pad ? mockCollectionSets.filter((s) => s.isPublic) : []), remote);
}

/** 市场只需要展柜标识，不拉取照片、价格和备注。 */
export async function cabinetKitReferences(ownerId: string): Promise<{ id: string; kitId?: string }[]> {
  if (!(await remoteBoot()) || demoLocal()) return getOwnedModels(ownerId);
  const rows = await kitRows(ownerId);
  const local = localModels(ownerId);
  const references = new Map(local.map(m => [m.id, m.kitId]));
  for (const row of rows) references.set(String(withId(row).id), String(row.kitId || ""));
  if (sharedAccount) {
    const keys = [...new Set([...references.values()].filter((id): id is string => !!id && id.startsWith("kit:")))];
    if (keys.length) {
      const {siteKitBatch} = await import("../kits/catalog");
      const visible = new Set((await siteKitBatch(keys)).map(row => row.id));
      for (const [model,id] of references) if (id?.startsWith("kit:") && !visible.has(id)) references.delete(model);
    }
  }
  return Array.from(references, ([id, kitId]) => ({ id, kitId }));
}

/**
 * 获取某用户的实体藏品：远程入库记录（权威）+ 本地副本（离线兜底）
 * + mock 内容，按 id 去重合并、用户新增置顶。
 */
export async function getOwnedModels(ownerId: string, requireServer = false): Promise<OwnedModel[]> {
  const remote = await remoteBoot();
  if (requireServer && !remote) throw Error("无法连接展柜");
  let added: OwnedModel[] = [];
  const legacyRows = new Set<string>();
  if (remote) {
    try {
      const rows = await ownerRows("owned_models", ownerId);
      added = mapRows(rows, row => {
        const model = mapOwned(row);
        if (model && !("productLine" in row)) legacyRows.add(model.id);
        return model;
      });
    } catch (error) { if (requireServer) throw error; added = []; }
  }
  /* localStorage 直读不经 zod 边界：旧状态值（building/sealed）在此归一为新四值 */
  const localAdded = localModels(ownerId);
  const base = demoModels(ownerId, remote);
  // 旧服务端没有目录字段时，保留本机录入的标签。已迁移的空值表示用户主动清除。
  const merged = mergeById(added, [...localAdded.filter(m => !requireServer || !m.baseUpdated), ...base]);
  if (legacyRows.size) {
    const local = new Map(localAdded.map(item => [item.id, item]));
    for (const item of merged) {
      const copy = local.get(item.id);
      if (copy && legacyRows.has(item.id) && item.brand === copy.brand && item.kitId === (copy.kitId || undefined)) {
        item.productLine = copy.productLine;
        item.marketPartIds = copy.marketPartIds;
      }
    }
  }
  return result(merged, remote);
}

/**
 * 获取虚拟收藏（远程 + 本地副本 + mock 内容，去重合并）。
 * 批次5⑤：photo 文件字段 → cover.url 派生（getVirtualCollectibles 原为全站
 * 唯一漏掉派生的读取端——owned_models 批次3④ 已有；范式同款：原始行取
 * filename，zod 解析后对象已剥 photo 列）。
 */
export async function getVirtualCollectibles(ownerId: string, requireServer = false): Promise<VirtualCollectible[]> {
  const remote = await remoteBoot();
  if (!remote && requireServer) throw Error("无法连接展柜");
  let mine: VirtualCollectible[] = [];
  if (remote) {
    try {
      mine = mapRows(await ownerRows("virtual_collectibles", ownerId), mapVirtual);
    } catch (error) { if (requireServer) throw error; mine = []; }
  }
  // 批次8：mock 垫底仅离线/本地演示放行（生产展柜只出真实行 + 本地副本）
  const base =
    !remote || demoLocal() ? mockVirtualCollectibles.filter((v) => v.ownerId === ownerId) : [];
  const local = localVirtual(ownerId, requireServer);
  return result(mergeById(mine, [...local, ...base]), remote);
}

/** 获取收藏集（远程 + 本地副本去重合并；mock 垫底仅离线/本地演示放行，批次8） */
export async function getCollectionSets(ownerHandle: string, requireServer = false): Promise<CollectionSet[]> {
  const remote = await remoteBoot();
  if (!remote && requireServer) throw Error("无法连接展柜");
  let mine: CollectionSet[] = [];
  if (remote) {
    try {
      mine = mapRows(await ownerRows("collection_sets", ownerHandle), mapSet);
    } catch (error) { if (requireServer) throw error; mine = []; }
  }
  // 批次8：mock 垫底仅离线/本地演示放行
  const base =
    !remote || demoLocal() ? mockCollectionSets.filter((s) => s.ownerHandle === ownerHandle) : [];
  const local = localSets(ownerHandle, requireServer);
  return result(mergeById(mine, [...local, ...base]), remote);
}

export async function getCollectionSet(
  ownerHandle: string,
  setId: string
): Promise<CollectionSet | undefined> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const row = await findPublicSet(ownerHandle, setId);
      const set = mapSet(row);
      if (set) return set;
    } catch { /* 回落本地副本/门控 mock */ }
  }
  // 本地副本（离线创建/编辑未写穿）优先于 mock 兜底——批次8 保留本机副本路径
  const local = localSet(ownerHandle, setId);
  // result 而非 mockReturn：本机副本命中时若远程可达，那 250ms 模拟延迟是纯白等
  //（posts.getPostById 同款修正）；离线时仍保留延迟以维持演示手感
  if (local?.isPublic && !local.reviewKey && !remote) return result(local, remote);
  // 批次8：生产远程无此集 → undefined（collections/[id] 页 notFound 404）；
  // 离线/本地演示回落 mock（本域无 DB 种子，本地演示靠它渲染）
  if (remote && !demoLocal()) return undefined;
  const found = findSetById(setId);
  return mockReturn(found && found.ownerHandle === ownerHandle ? found : undefined);
}
