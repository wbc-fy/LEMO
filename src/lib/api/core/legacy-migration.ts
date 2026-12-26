import { buildConfig, storageKeys } from "../../config";
import { pb, sessionUserId } from "../../pocketbase";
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

function candidates(owner: string) {
  const rows: Candidate[] = [];
  const deleted = new Set(read<string[]>(storageKeys.deletedModels, []));
  for (const m of read<OwnedModel[]>(storageKeys.addedModels, [])) {
    if (m?.ownerId === owner && !m.baseUpdated && !deleted.has(m.id))
      rows.push({ table: "owned_models", id: m.id, serialize: () => serializeOwnedModel(m) });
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
  const pending = new Set(read<string[]>(storageKeys.pendingLocalPosts, []));
  const stale = new Set(read<string[]>(storageKeys.staleLocalPosts, []));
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
    if (!row.id) continue;
    const key = row.table + ":" + row.id;
    result.set(key, result.has(key) ? null : row); // 本机重号也不选第一条
  }
  return result;
}

async function exists({ table, id }: Candidate, owner: string) {
  if (table !== "posts" && table !== "build_sessions") return !!await ownerRecord(table, owner, id);
  const filter = table === "posts"
    ? `authorId=${q(owner)} && (legacyId=${q(id)} || (legacyId="" && id=${q(id)}))`
    : `ownerId=${q(owner)} && modelId=${q(id)}`;
  const { items } = await pb().collection(table).getList(1, 2, { filter, requestKey: rk(), cache: "no-store" });
  if (items.length > 1) throw Error("旧记录编号重复");
  return items.length === 1;
}

async function resume(owner: string, key: string) {
  // v1 完成的旧库可能包含后来删除的记录，绝不能重放。
  if (read("lemo.migrated.v1", false)) return;
  const saved = read<string[] | null>(key, null);
  if (saved && (!Array.isArray(saved) || !saved.length)) return;
  const source = candidates(owner);
  const pending = new Set(saved ?? source.keys());
  if (!saved && !storageSet(key, [...pending])) return;
  for (const id of pending) {
    if (owner !== sessionUserId()) return;
    const candidate = source.get(id);
    if (candidate === null) continue;
    try {
      if (candidate && !await exists(candidate, owner)) {
        checkOwner(owner);
        // 查重期间可能已经删除、修改、撤回或由正常同步确认，重新核对后再创建。
        const latest = candidates(owner).get(id);
        if (!latest || JSON.stringify(latest.serialize()) !== JSON.stringify(candidate.serialize())) continue;
        const row = await pb().collection(candidate.table).create<Row>(candidate.serialize());
        checkOwner(owner);
        if (!row.id || row[candidate.table === "posts" ? "authorId" : "ownerId"] !== owner) continue;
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
