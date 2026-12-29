import { cabinetClient, cabinetOwner } from "../cabinet/identity";
import { sharedAccount } from "./site-routing";
import { buildConfig, domesticEdition, internationalEdition, storageKeys } from "../../config";
import { pb, sessionUserId } from "../../pocketbase";
import { normalizeCabinetStatus } from "../../schemas";
import type { BuildSessionState, CollectionSet, OwnedModel, Post, VirtualCollectible } from "../../types";
import { storageSet } from "../../utils";
import { checkOwner, ownerRecord } from "./owner-record";
import { q, rk, type Row } from "./records";
import { serializeNewPost, serializeOwnedModel, serializeSession, serializeSet, serializeVirtual } from "./serializers";

// 解析或存储异常时停止本轮，不把损坏或无法读取的清单解释为“已完成”或“从头再来”。
function read<T>(key: string, fallback: T): T {
  const raw = window.localStorage.getItem(key);
  return raw === null ? fallback : JSON.parse(raw);
}

type Table = "owned_models" | "virtual_collectibles" | "collection_sets" | "posts" | "build_sessions";
type Candidate = { table: Table; id: string; serialize: () => Row };

// new Set(null) 会静默得到空集，不能据此断言用户从未删除藏品或撤下帖子。
function readIds(key: string) {
  const ids = read<unknown>(key, []);
  if (!Array.isArray(ids) || !ids.every(id => typeof id === "string" && id.length > 0))
    throw Error("无法核对旧数据清单");
  return new Set<string>(ids);
}

function candidates(owner: string) {
  const rows: Candidate[] = [];
  const deleted = readIds(storageKeys.deletedModels);
  for (const m of read<OwnedModel[]>(storageKeys.addedModels, [])) {
    if (m?.ownerId === owner && !m.baseUpdated && !deleted.has(m.id)) {
      // 本机旧副本未经过服务端的四状态迁移。仅转换已知旧值，其他值仍交给服务端校验。
      const status: unknown = m.status;
      const item = status === "sealed" || status === "building"
        ? { ...m, status: normalizeCabinetStatus(status) } : m;
      rows.push({ table: "owned_models", id: m.id, serialize: () => serializeOwnedModel(item) });
    }
  }
  for (const v of read<VirtualCollectible[]>(storageKeys.virtualCollectibles, [])) {
    if (v?.ownerId === owner && !v.baseUpdated)
      rows.push({ table: "virtual_collectibles", id: v.id, serialize: () => serializeVirtual(v) });
  }
  for (const s of read<CollectionSet[]>(storageKeys.userSets, [])) {
    if (s?.ownerId === owner && !s.baseUpdated)
      rows.push({ table: "collection_sets", id: s.id, serialize: () => serializeSet(s) });
  }
  // 发帖会公开内容，只接续明确待上传的发布操作。草稿、已撤下和来源不明的副本原样保留。
  const pending = readIds(storageKeys.pendingLocalPosts);
  const stale = readIds(storageKeys.staleLocalPosts);
  for (const p of read<Post[]>(storageKeys.localPosts, [])) {
    if (p?.authorId === owner && pending.has(p.id) && !stale.has(p.id) && (!p.status || p.status === "published"))
      rows.push({ table: "posts", id: p.id, serialize: () => serializeNewPost(p) });
  }
  for (const s of read<(BuildSessionState & { ownerId?: string })[]>(buildConfig.indexStorageKey, [])) {
    if (s?.ownerId === owner)
      rows.push({ table: "build_sessions", id: s.modelId, serialize: () => serializeSession(s) });
  }
  const result = new Map<string, Candidate | null>();
  for (const row of rows) {
    if (typeof row.id !== "string" || !row.id) continue;
    const key = row.table + ":" + row.id;
    result.set(key, result.has(key) ? null : row); // 本机重号也不选第一条
  }
  return result;
}

function matches(row: Row, { table, id }: Candidate, owner: string) {
  const account = table === "posts" ? row.authorId : row.ownerId;
  const key = table === "build_sessions" ? row.modelId : row.legacyId || row.id;
  return typeof row.id === "string" && !!row.id && account === (table === "posts" ? owner : cabinetOwner(owner)) && key === id;
}

async function exists(candidate: Candidate, owner: string) {
  const { table, id } = candidate;
  if (table !== "posts" && table !== "build_sessions") return !!await ownerRecord(table, owner, id);
  const filter = table === "posts"
    ? `authorId=${q(owner)} && (legacyId=${q(id)} || (legacyId="" && id=${q(id)}))`
    : `ownerId=${q(cabinetOwner(owner))} && modelId=${q(id)}`;
  const client = table === "posts" ? pb() : cabinetClient();
  const { items } = await client.collection(table).getList(1, 2, { filter, requestKey: rk(), cache: "no-store" });
  if (items.length > 1 || (items.length === 1 && !matches(items[0], candidate, owner)))
    throw Error("无法核对旧记录归属或编号");
  return items.length === 1;
}

async function resume(owner: string, key: string) {
  // v1 完成的旧库可能包含后来删除的记录，绝不能重放。
  if (read("lemo.migrated.v1", false) !== false) return;
  // 缺键才是首次启动。JSON null 或部分损坏的清单都必须留在原处，避免重放已删除的行。
  const saved = read<unknown>(key, undefined);
  if (saved !== undefined && (!Array.isArray(saved) || !saved.length ||
      !saved.every(id => typeof id === "string" && /^(owned_models|virtual_collectibles|collection_sets|posts|build_sessions):.+/.test(id)))) return;
  const source = candidates(owner);
  const pending = new Set<string>(saved ?? source.keys());
  if (saved === undefined && !storageSet(key, [...pending])) return;
  for (const id of pending) {
    if (owner !== sessionUserId()) return;
    // 查模型和打开展柜也会触发启动迁移。双版保留原账号的待发布项，
    // 不能凭原站登录态自动查重或发布，更不能把延后处理记成已完成。
    if ((domesticEdition || internationalEdition) && id.startsWith("posts:")) continue;
    const candidate = source.get(id);
    if (candidate === null) continue;
    try {
      if (candidate && !await exists(candidate, owner)) {
        checkOwner(owner);
        // 查重期间可能已经删除、修改、撤回或由正常同步确认，重新核对后再创建。
        const latest = candidates(owner).get(id);
        if (!latest || JSON.stringify(latest.serialize()) !== JSON.stringify(candidate.serialize())) continue;
        const tools = sharedAccount && candidate.table !== "posts";
        const data = candidate.serialize();
        if (tools) data.ownerId = cabinetOwner(owner);
        const row = await (tools ? cabinetClient() : pb()).collection(candidate.table).create<Row>(data);
        checkOwner(owner);
        if (!matches(row, candidate, owner)) continue;
      }
      checkOwner(owner);
      pending.delete(id);
      if (!storageSet(key, [...pending])) return;
    } catch { /* 失败项留在清单中，下一次启动查重后再试。 */ }
  }
}

export async function migrateLocalData(owner: string) {
  const key = "lemo.migrated.v2:" + owner;
  try {
    if (typeof navigator !== "undefined" && navigator.locks) {
      await navigator.locks.request(key, () => resume(owner, key));
    } else await resume(owner, key);
  } catch { /* 本地存储受限不能阻塞登录或公共读取。 */ }
}
