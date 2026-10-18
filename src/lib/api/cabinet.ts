/**
 * 数字展柜域（数据访问层拆分模块 6/8）—— 实体藏品 / 虚拟收藏 / 收藏集。
 * 模式详见 ./index.ts 总纲；本域特有：读 = 远程行（权威）+ localStorage 副本
 * （离线兜底）+ mock 内容三路按 id 去重合并、用户新增置顶；写 = 本地立即写 +
 * 远程写穿，两路都失败才抛错（录入表单错误态展示，规范 §04.2）。
 * getFeaturedSets 虽被广场页消费，但查 collection_sets 表返回 CollectionSet，
 * 归本域（调用方经 barrel 零感知）。
 */
import { storageKeys } from "../config";
import {
  CURRENT_USER_ID,
  findSetById,
  mockCollectionSets,
  mockOwnedModels,
  mockPublicModels,
  mockVirtualCollectibles,
} from "../mock";
import { pb } from "../pocketbase";
import {
  collectionSetSchema,
  normalizeCabinetStatus,
  ownedModelSchema,
  parseRow,
  parseRows,
  virtualCollectibleSchema,
} from "../schemas";
import type { CollectionSet, OwnedModel, VirtualCollectible } from "../types";
import { storageGet, storageSet } from "../utils";
import {
  delay,
  listRows,
  mergeById,
  mockReturn,
  q,
  remoteBoot,
  result,
  rk,
  rowByLegacyId,
  serializeOwnedModel,
  serializeSet,
  serializeVirtual,
  withId,
} from "./core";
import type { Row } from "./core";

/** 广场"精选收藏集"横向栏：仅公开收藏集（远程公开集 + mock 内容集） */
export async function getFeaturedSets(): Promise<CollectionSet[]> {
  const remote = await remoteBoot();
  let pub: CollectionSet[] = [];
  if (remote) {
    try {
      const rows = await listRows("collection_sets", "isPublic=true", "-created");
      pub = parseRows(collectionSetSchema, rows.map(withId));
    } catch { pub = []; }
  }
  return result(mergeById(pub, mockCollectionSets.filter((s) => s.isPublic)), remote);
}

/* ---------- 数字展柜 ---------- */

/**
 * 获取某用户的实体藏品：远程入库记录（权威）+ 本地副本（离线兜底）
 * + mock 内容，按 id 去重合并、用户新增置顶。
 */
export async function getOwnedModels(ownerId: string): Promise<OwnedModel[]> {
  const remote = await remoteBoot();
  let added: OwnedModel[] = [];
  if (remote) {
    try {
      const rows = await listRows("owned_models", `ownerId=${q(ownerId)}`, "-created");
      added = parseRows(ownedModelSchema, rows.map(withId));
    } catch { added = []; }
  }
  /* localStorage 直读不经 zod 边界：旧状态值（building/sealed）在此归一为新四值 */
  const localAdded = storageGet<OwnedModel[]>(storageKeys.addedModels, [])
    .filter((m) => m.ownerId === ownerId)
    .map((m) => ({ ...m, status: normalizeCabinetStatus(m.status) }));
  const base =
    ownerId === CURRENT_USER_ID
      ? [...mockOwnedModels, ...mockPublicModels.filter((m) => m.ownerId === ownerId)]
      : mockPublicModels.filter((m) => m.ownerId === ownerId);
  return result(mergeById(added, [...localAdded, ...base]), remote);
}

/** 获取虚拟收藏（远程 + 本地副本 + mock 内容，去重合并） */
export async function getVirtualCollectibles(ownerId: string): Promise<VirtualCollectible[]> {
  const remote = await remoteBoot();
  let mine: VirtualCollectible[] = [];
  if (remote) {
    try {
      const rows = await listRows("virtual_collectibles", `ownerId=${q(ownerId)}`, "-created");
      mine = parseRows(virtualCollectibleSchema, rows.map(withId));
    } catch { mine = []; }
  }
  const base = mockVirtualCollectibles.filter((v) => v.ownerId === ownerId);
  const local = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []).filter(
    (v) => v.ownerId === ownerId
  );
  return result(mergeById(mine, [...local, ...base]), remote);
}

/**
 * 新增实体藏品：本地副本立即写入（离线可用），远程创建成功即服务器权威；
 * 两路都失败才抛错（由录入表单的错误态展示，规范 §04.2）。
 */
export async function addOwnedModel(item: OwnedModel): Promise<{ ok: boolean }> {
  const existing = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const localOk = storageSet(storageKeys.addedModels, [item, ...existing]);
  const remote = await remoteBoot();
  let remoteOk = false;
  if (remote) {
    try {
      if (!(await rowByLegacyId("owned_models", item.id))) {
        await pb().collection("owned_models").create(serializeOwnedModel(item));
      }
      remoteOk = true;
    } catch { remoteOk = false; }
  }
  if (!remote) await delay(150); // 纯本地路径模拟提交延迟，让加载态可见
  if (!remoteOk && !localOk) {
    throw new Error("藏品未保存：服务器与本地存储均写入失败，请检查网络或浏览器存储设置后重试");
  }
  return { ok: true };
}

/** 获取收藏集（远程 + 本地副本 + mock 内容，去重合并） */
export async function getCollectionSets(ownerHandle: string): Promise<CollectionSet[]> {
  const remote = await remoteBoot();
  let mine: CollectionSet[] = [];
  if (remote) {
    try {
      const rows = await listRows("collection_sets", `ownerHandle=${q(ownerHandle)}`, "-created");
      mine = parseRows(collectionSetSchema, rows.map(withId));
    } catch { mine = []; }
  }
  const base = mockCollectionSets.filter((s) => s.ownerHandle === ownerHandle);
  const local = storageGet<CollectionSet[]>(storageKeys.userSets, []).filter(
    (s) => s.ownerHandle === ownerHandle
  );
  return result(mergeById(mine, [...local, ...base]), remote);
}

export async function getCollectionSet(
  ownerHandle: string,
  setId: string
): Promise<CollectionSet | undefined> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const row = await pb()
        .collection("collection_sets")
        .getFirstListItem<Row & { id: string }>(`legacyId=${q(setId)} && ownerHandle=${q(ownerHandle)}`, {
          requestKey: rk(),
        })
        .catch(() => null);
      if (row) {
        const parsed = parseRow(collectionSetSchema, withId(row));
        if (parsed) return parsed;
      }
    } catch { /* 回落本地/mock */ }
  }
  const local = storageGet<CollectionSet[]>(storageKeys.userSets, []).find(
    (s) => s.id === setId && s.ownerHandle === ownerHandle
  );
  if (local) return mockReturn(local);
  const found = findSetById(setId);
  return mockReturn(found && found.ownerHandle === ownerHandle ? found : undefined);
}

/** 保存/更新收藏集：本地 upsert + 远程 upsert（按 legacyId 定位） */
export async function saveCollectionSet(set: CollectionSet): Promise<{ ok: boolean }> {
  const all = storageGet<CollectionSet[]>(storageKeys.userSets, []);
  const localOk = storageSet(storageKeys.userSets, [set, ...all.filter((s) => s.id !== set.id)]);
  const remote = await remoteBoot();
  let remoteOk = false;
  if (remote) {
    try {
      const existing = await rowByLegacyId("collection_sets", set.id);
      if (existing) await pb().collection("collection_sets").update(existing.id, serializeSet(set));
      else await pb().collection("collection_sets").create(serializeSet(set));
      remoteOk = true;
    } catch { remoteOk = false; }
  }
  if (!remoteOk && !localOk) throw new Error("收藏集未保存：服务器与本地存储均写入失败");
  return { ok: true };
}
