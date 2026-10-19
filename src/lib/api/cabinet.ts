/**
 * 数字展柜域（数据访问层拆分模块 6/8）—— 实体藏品 / 虚拟收藏 / 收藏集。
 * 模式详见 ./index.ts 总纲；本域特有：读 = 远程行（权威）+ localStorage 副本
 * （离线兜底）按 id 去重合并、用户新增置顶；mock 内容垫底仅离线/本地演示放行
 * （批次8 demoLocal 门控——展柜内容无 DB 种子，本地演示靠它撑窗口；生产远程
 * 含生产 demo 壳账号登录一律不垫）。写 = 本地立即写 +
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
import { isDemoSession, pb } from "../pocketbase";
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
  currentOwnerId,
  delay,
  demoLocal,
  derivePhotoUrl,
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
  uploadPhoto,
  withId,
} from "./core";
import type { Row } from "./core";

/** 广场"精选收藏集"横向栏：仅公开收藏集（远程公开集；mock 内容集仅离线/本地演示垫底，批次8） */
export async function getFeaturedSets(): Promise<CollectionSet[]> {
  const remote = await remoteBoot();
  let pub: CollectionSet[] = [];
  if (remote) {
    try {
      const rows = await listRows("collection_sets", "isPublic=true", "-created");
      pub = parseRows(collectionSetSchema, rows.map(withId));
    } catch { pub = []; }
  }
  const pad = !remote || demoLocal();
  return result(mergeById(pub, pad ? mockCollectionSets.filter((s) => s.isPublic) : []), remote);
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
      added = rows
        .map((r) => {
          const parsed = parseRow(ownedModelSchema, withId(r));
          if (!parsed) return null;
          // 批次3④：photo 文件字段 → cover.url 绝对地址（getURL 需原始行的
          // collectionId/id，zod 解析后的对象已被剥掉，故在解析前取）
          const filename = typeof r.photo === "string" ? r.photo : "";
          const url = filename ? pb().files.getURL(r, filename) : "";
          return url ? { ...parsed, cover: { ...parsed.cover, url } } : parsed;
        })
        .filter((m): m is OwnedModel => m !== null);
    } catch { added = []; }
  }
  /* localStorage 直读不经 zod 边界：旧状态值（building/sealed）在此归一为新四值 */
  const localAdded = storageGet<OwnedModel[]>(storageKeys.addedModels, [])
    .filter((m) => m.ownerId === ownerId)
    .map((m) => ({ ...m, status: normalizeCabinetStatus(m.status) }));
  // mock 种子内容（om1-om11 示例藏品）只对演示身份显示：mock 模式（ownerId=u1）
  // 或远程演示会话（isDemoSession）；真实注册用户只看自己的服务器数据，不混入 demo 示例。
  // 批次8：外层再加离线/本地演示门控——生产远程（isLocalBackend()=false，含生产
  // demo 壳账号登录）一律不垫 mock；本地演示展柜体验不变（本域无 DB 种子）
  let base: OwnedModel[] = [];
  if (!remote || demoLocal()) {
    base =
      ownerId === CURRENT_USER_ID || isDemoSession()
        ? [...mockOwnedModels, ...mockPublicModels.filter((m) => m.ownerId === ownerId)]
        : mockPublicModels.filter((m) => m.ownerId === ownerId);
  }
  // 批次3 删除墓碑：mock 种子内容无远程/本地行，删除后仍会被 base 重新并入，
  // 须按 deletedModels 过滤才能跨刷新持久消失（真实行删除后本就查不到，过滤冗余无害）
  const deleted = new Set(storageGet<string[]>(storageKeys.deletedModels, []));
  const merged = mergeById(added, [...localAdded, ...base]).filter((m) => !deleted.has(m.id));
  return result(merged, remote);
}

/**
 * 获取虚拟收藏（远程 + 本地副本 + mock 内容，去重合并）。
 * 批次5⑤：photo 文件字段 → cover.url 派生（getVirtualCollectibles 原为全站
 * 唯一漏掉派生的读取端——owned_models 批次3④ 已有；范式同款：原始行取
 * filename，zod 解析后对象已剥 photo 列）。
 */
export async function getVirtualCollectibles(ownerId: string): Promise<VirtualCollectible[]> {
  const remote = await remoteBoot();
  let mine: VirtualCollectible[] = [];
  if (remote) {
    try {
      const rows = await listRows("virtual_collectibles", `ownerId=${q(ownerId)}`, "-created");
      mine = rows
        .map((r) => {
          const parsed = parseRow(virtualCollectibleSchema, withId(r));
          if (!parsed) return null;
          const url = derivePhotoUrl(r);
          return url ? { ...parsed, cover: { ...parsed.cover, url } } : parsed;
        })
        .filter((v): v is VirtualCollectible => v !== null);
    } catch { mine = []; }
  }
  // 批次8：mock 垫底仅离线/本地演示放行（生产展柜只出真实行 + 本地副本）
  const base =
    !remote || demoLocal() ? mockVirtualCollectibles.filter((v) => v.ownerId === ownerId) : [];
  const local = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []).filter(
    (v) => v.ownerId === ownerId
  );
  return result(mergeById(mine, [...local, ...base]), remote);
}

/**
 * 批次5⑤：虚拟收藏换封面——photo 文件两步写 + 本地副本 cover.url 回填。
 * mock 种子项（无远程行）先"提升"为真实行再传图（saveOwnedModel 编辑提升同款：
 * serializeVirtual 盖当前会话 ownerId，legacyId=原 id → mergeById 远程压 mock）。
 * 返回更新后的藏品（UI 以返回值刷新状态）；离线/上传失败返回 null（UI 提示重试）。
 */
export async function saveVirtualPhoto(
  item: VirtualCollectible,
  file: File
): Promise<VirtualCollectible | null> {
  if (!(await remoteBoot())) return null;
  let row = await rowByLegacyId("virtual_collectibles", item.id);
  if (!row) {
    try {
      row = await pb()
        .collection("virtual_collectibles")
        .create<Row & { id: string }>(serializeVirtual(item));
    } catch {
      return null; // 提升失败（弱网等）：不改本地，UI 提示重试
    }
  }
  const uploaded = await uploadPhoto("virtual_collectibles", row.id, file);
  if (!uploaded) return null;
  const saved: VirtualCollectible = { ...item, cover: { ...item.cover, url: uploaded.url } };
  const list = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []);
  storageSet(
    storageKeys.virtualCollectibles,
    list.some((v) => v.id === saved.id)
      ? list.map((v) => (v.id === saved.id ? saved : v))
      : [saved, ...list]
  );
  return saved;
}

/** 照片上传成功后回填本地副本的 cover.url（离线兜底路径也能显示照片） */
function patchLocalCoverUrl(item: OwnedModel, url: string): OwnedModel {
  const saved: OwnedModel = { ...item, cover: { ...item.cover, url } };
  const list = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  storageSet(storageKeys.addedModels, list.map((m) => (m.id === saved.id ? saved : m)));
  return saved;
}

/**
 * 新增实体藏品：本地副本立即写入（离线可用），远程创建成功即服务器权威；
 * 两路都失败才抛错（由录入表单的错误态展示，规范 §04.2）。
 * 批次3④：可选 photo 文件随行上传，成功则返回带 cover.url 的最终版本
 * （调用方以返回值入列表，而非传入的原对象）。离线路径照片不上传（本地
 * 副本存渐变占位封面）——联网后编辑重选可补传。
 */
export async function addOwnedModel(item: OwnedModel, photo?: File | null): Promise<OwnedModel> {
  const existing = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const localOk = storageSet(storageKeys.addedModels, [item, ...existing]);
  const remote = await remoteBoot();
  let remoteOk = false;
  let rowId = "";
  if (remote) {
    try {
      const dup = await rowByLegacyId("owned_models", item.id);
      if (dup) {
        rowId = dup.id; // 幂等：同 legacyId 已存在（重复提交/迁移残留）直接复用
      } else {
        const created = await pb()
          .collection("owned_models")
          .create<{ id: string }>(serializeOwnedModel(item));
        rowId = created.id;
      }
      remoteOk = true;
    } catch { remoteOk = false; }
  }
  let saved = item;
  if (photo && remoteOk && rowId) {
    const uploaded = await uploadPhoto("owned_models", rowId, photo);
    if (uploaded) saved = patchLocalCoverUrl(item, uploaded.url);
  }
  if (!remote) await delay(150); // 纯本地路径模拟提交延迟，让加载态可见
  if (!remoteOk && !localOk) {
    throw new Error("藏品未保存：服务器与本地存储均写入失败，请检查网络或浏览器存储设置后重试");
  }
  return saved;
}

/**
 * 保存/更新实体藏品（批次3：详情编辑解禁）：本地 upsert（按 id 替换、置顶）+
 * 远程 upsert（按 legacyId 定位，存在则 update 否则 create）。编辑 mock 种子内容
 * （无远程行）时将其"提升"为真实行（legacyId=同 id），序列化器盖当前会话 ownerId。
 * 若该 id 曾被删除（墓碑），编辑即撤销墓碑（重新拥有）。两路都失败才抛错。
 * 批次3④：可选 photo 文件随行上传（替换旧图），成功则返回带 cover.url 的最终版本。
 */
export async function saveOwnedModel(item: OwnedModel, photo?: File | null): Promise<OwnedModel> {
  // 本地副本也盖当前会话 ownerId（与远程序列化器一致）：编辑 mock 种子项（ownerId=u1）
  // 时若不盖，刷新后 getOwnedModels 按 owner.id 过滤本地行会漏掉它（远程行已盖故不受影响）
  const stamped: OwnedModel = { ...item, ownerId: currentOwnerId() };
  const all = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const localOk = storageSet(storageKeys.addedModels, [stamped, ...all.filter((m) => m.id !== stamped.id)]);
  const deleted = storageGet<string[]>(storageKeys.deletedModels, []);
  if (deleted.includes(stamped.id)) {
    storageSet(storageKeys.deletedModels, deleted.filter((x) => x !== stamped.id));
  }
  const remote = await remoteBoot();
  let remoteOk = false;
  let rowId = "";
  if (remote) {
    try {
      const existing = await rowByLegacyId("owned_models", stamped.id);
      if (existing) {
        await pb().collection("owned_models").update(existing.id, serializeOwnedModel(stamped));
        rowId = existing.id;
      } else {
        const created = await pb()
          .collection("owned_models")
          .create<{ id: string }>(serializeOwnedModel(stamped));
        rowId = created.id;
      }
      remoteOk = true;
    } catch { remoteOk = false; }
  }
  let saved = stamped;
  if (photo && remoteOk && rowId) {
    const uploaded = await uploadPhoto("owned_models", rowId, photo);
    if (uploaded) saved = patchLocalCoverUrl(stamped, uploaded.url);
  }
  if (!remoteOk && !localOk) throw new Error("藏品未保存：服务器与本地存储均写入失败");
  return saved;
}

/**
 * 删除实体藏品（批次3）：本地移除 + 加墓碑（防 mock 种子内容刷新后重现）+
 * 远程删行（按 legacyId 定位）。服务端 deleteRule 按 ownerId 隔离（非本人 404，
 * 静默失败）；无远程行视为已删（幂等）。墓碑保证 UI 侧跨刷新持久消失。
 */
export async function deleteOwnedModel(id: string): Promise<{ ok: boolean }> {
  const all = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const localOk = storageSet(storageKeys.addedModels, all.filter((m) => m.id !== id));
  const deleted = storageGet<string[]>(storageKeys.deletedModels, []);
  if (!deleted.includes(id)) storageSet(storageKeys.deletedModels, [...deleted, id]);
  const remote = await remoteBoot();
  let remoteOk = true;
  if (remote) {
    try {
      const existing = await rowByLegacyId("owned_models", id);
      if (existing) await pb().collection("owned_models").delete(existing.id);
    } catch { remoteOk = false; }
  }
  if (!remoteOk && !localOk) throw new Error("藏品未删除：服务器与本地均删除失败");
  return { ok: true };
}

/** 获取收藏集（远程 + 本地副本去重合并；mock 垫底仅离线/本地演示放行，批次8） */
export async function getCollectionSets(ownerHandle: string): Promise<CollectionSet[]> {
  const remote = await remoteBoot();
  let mine: CollectionSet[] = [];
  if (remote) {
    try {
      const rows = await listRows("collection_sets", `ownerHandle=${q(ownerHandle)}`, "-created");
      mine = parseRows(collectionSetSchema, rows.map(withId));
    } catch { mine = []; }
  }
  // 批次8：mock 垫底仅离线/本地演示放行
  const base =
    !remote || demoLocal() ? mockCollectionSets.filter((s) => s.ownerHandle === ownerHandle) : [];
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
    } catch { /* 回落本地副本/门控 mock */ }
  }
  // 本地副本（离线创建/编辑未写穿）优先于 mock 兜底——批次8 保留本机副本路径
  const local = storageGet<CollectionSet[]>(storageKeys.userSets, []).find(
    (s) => s.id === setId && s.ownerHandle === ownerHandle
  );
  if (local) return mockReturn(local);
  // 批次8：生产远程无此集 → undefined（collections/[id] 页 notFound 404）；
  // 离线/本地演示回落 mock（本域无 DB 种子，本地演示靠它渲染）
  if (remote && !demoLocal()) return undefined;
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
