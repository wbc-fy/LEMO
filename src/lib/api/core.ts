/**
 * api 包内核 —— 共享工具与远程启动链（数据访问层拆分模块 1/8）
 * 为什么存在：原 api.ts 单文件混合「工具 + 启动 + 七域」；七个域文件全部依赖
 *   本文件的 mock 回落 / 远程查询 / 序列化 / 写穿原语。先沉底是防循环依赖的
 *   先决步骤（migrateAndPull 用到全部 5 个序列化器，放域文件则 core→域 = 循环）。
 * 职责：delay/mockReturn/result（mock 回落兜底）、Row/q/withId/mergeById/rk/
 *   listRows/rowByLegacyId（远程查询原语）、序列化器 ×5（前端类型 → PB 行）、
 *   remoteBoot（探测 → 登录 → 迁移/拉取）、upsertSession/syncInteraction（写穿原语）。
 * 不管什么：任何域业务函数（见各域文件）；公开面仅 remoteBoot —— 本文件其余
 *   导出均为"包内导出"供域文件 import，index.ts 不 re-export（内部工具不泄入公开面）。
 * 防循环规则：本文件只 import config/mock/pocketbase/schemas/types/utils 六个叶子。
 */
import { apiConfig, buildConfig, storageKeys } from "../config";
import { CURRENT_USER_ID } from "../mock";
import { ensureSession, isServer, pb, remoteAvailable } from "../pocketbase";
import { buildSessionSchema, parseRows } from "../schemas";
import type {
  BuildSessionState,
  CollectionSet,
  OwnedModel,
  Post,
  VirtualCollectible,
} from "../types";
import { storageGet, storageSet } from "../utils";

/* ---------- 内部工具（mock 回落路径） ---------- */

/** 模拟网络延迟（仅 mock 回落路径使用） */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 统一的 mock 返回：延迟 + 深拷贝，避免调用方意外修改原始数据 */
async function mockReturn<T>(data: T): Promise<T> {
  if (apiConfig.mockLatencyMs > 0) await delay(apiConfig.mockLatencyMs);
  // structuredClone 在目标浏览器不可用时降级为直接返回（数据只读为主，风险低）
  try {
    return typeof structuredClone === "function" ? structuredClone(data) : data;
  } catch {
    return data;
  }
}

/** 远程模式直接返回（无人为延迟）；mock 模式保留模拟延迟与深拷贝 */
async function result<T>(data: T, remote: boolean): Promise<T> {
  return remote ? data : mockReturn(data);
}

/* ---------- 内部工具（远程路径） ---------- */

type Row = Record<string, unknown>;

/** PB filter 字符串安全引号（转义反斜杠与双引号） */
function q(v: string): string {
  return `"${String(v).replace(/[\\"]/g, "\\$&")}"`;
}

/** 远程行 → 前端行：legacyId（客户端稳定 ID）映射回 id */
function withId(row: Row): Row {
  const legacy = row.legacyId;
  return typeof legacy === "string" && legacy ? { ...row, id: legacy } : row;
}

/** 按 id 合并去重（primary 优先在前：用户新数据置顶，mock 内容垫底） */
function mergeById<T extends { id: string }>(primary: T[], secondary: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of [...primary, ...secondary]) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** 每次请求唯一 requestKey：禁用 SDK 的"同键并发请求自动取消"，避免误伤 */
function rk(): string {
  return `lemo_${Math.random().toString(36).slice(2)}`;
}

/** 远程列表查询（单页 200 条足够演示规模） */
async function listRows(collection: string, filter?: string, sort?: string): Promise<Row[]> {
  const res = await pb()
    .collection(collection)
    .getList<Row>(1, 200, { filter: filter ?? "", sort: sort ?? "", requestKey: rk() });
  return res.items;
}

/** 按 legacyId 查一行；不存在/失败返回 null */
async function rowByLegacyId(
  collection: string,
  legacyId: string
): Promise<(Row & { id: string }) | null> {
  try {
    return await pb()
      .collection(collection)
      .getFirstListItem<Row & { id: string }>(`legacyId=${q(legacyId)}`, { requestKey: rk() });
  } catch {
    return null;
  }
}

/* ---------- 序列化：前端类型 → PB 行 ---------- */
/* 约定：可选字段一律补默认值（空串/空数组/0/true），PB 列不接受 undefined；
   legacyId 恒为前端稳定 ID，读取端经 withId 映射回 id（规范 §04.2）。 */

/** 实体藏品 → PB 行：brand/note 空串兜底、boxes 默认 1、price/progress/buildLog 允许 null */
function serializeOwnedModel(m: OwnedModel): Row {
  return {
    legacyId: m.id,
    ownerId: m.ownerId,
    modelName: m.modelName,
    brand: m.brand ?? "",
    status: m.status,
    cover: m.cover,
    addedAt: m.addedAt,
    boxes: m.boxes ?? 1,
    price: m.price ?? null,
    progress: m.progress ?? null,
    note: m.note ?? "",
    buildLog: m.buildLog ?? null,
  };
}

/** 虚拟收藏 → PB 行：achievementIds 默认空数组（成就为可选挂载） */
function serializeVirtual(v: VirtualCollectible): Row {
  return {
    legacyId: v.id,
    ownerId: v.ownerId,
    modelName: v.modelName,
    modelId: v.modelId,
    mode: v.mode,
    completedAt: v.completedAt,
    cover: v.cover,
    achievementIds: v.achievementIds ?? [],
  };
}

/** 收藏集 → PB 行：subtitle 空串、blocks 空数组、isPublic 默认 true（新建即公开语义） */
function serializeSet(s: CollectionSet): Row {
  return {
    legacyId: s.id,
    ownerId: s.ownerId,
    ownerHandle: s.ownerHandle,
    title: s.title,
    subtitle: s.subtitle ?? "",
    cover: s.cover,
    blocks: s.blocks ?? [],
    updatedAt: s.updatedAt,
    isPublic: s.isPublic ?? true,
  };
}

/** 帖子 → PB 行：计数默认 0、数组默认空、广告与关联字段默认空值（§08.2 标识不丢） */
function serializePost(p: Post): Row {
  return {
    legacyId: p.id,
    board: p.board,
    kind: p.kind,
    title: p.title,
    authorId: p.authorId,
    authorName: p.authorName,
    authorAvatar: p.authorAvatar,
    time: p.time,
    lastReplyTime: p.lastReplyTime,
    likes: p.likes ?? 0,
    views: p.views ?? 0,
    excerpt: p.excerpt ?? "",
    covers: p.covers ?? [],
    tags: p.tags ?? [],
    comments: p.comments ?? [],
    isAd: p.isAd ?? false,
    adLabel: p.adLabel ?? "",
    linkedModelId: p.linkedModelId ?? "",
    linkedSetIds: p.linkedSetIds ?? null,
    featured: p.featured ?? false,
  };
}

/** 会话 → PB 行：ownerId 恒演示身份（服务端按此列区分设备归属，换账号体系时唯一改动点） */
function serializeSession(s: BuildSessionState): Row {
  return {
    ownerId: CURRENT_USER_ID,
    modelId: s.modelId,
    stepIndex: s.stepIndex,
    speed: s.speed,
    mode: s.mode,
    skippedStepIds: s.skippedStepIds ?? null,
    // M5-B 布局两列（PB build_sessions 需含 layout/stepOrder 字段，见 backend/setup.mjs）
    layout: s.layout ?? null,
    stepOrder: s.stepOrder ?? null,
    completedAt: s.completedAt ?? null,
    updatedAt: s.updatedAt,
  };
}

/* ---------- 远程启动：探测 → 登录 → 迁移/拉取 ---------- */

const MIGRATION_KEY = "lemo.migrated.v1";
let bootPromise: Promise<boolean> | null = null;

/**
 * 远程启动（幂等，可被任意 API 调用触发）：
 *   健康探测 → 演示账号登录 → 客户端一次性迁移 + 拉取其他设备数据。
 * 返回是否进入远程模式；失败不缓存（下次调用重新探测，后端晚启动也能自动接入）。
 */
export function remoteBoot(force = false): Promise<boolean> {
  if (!bootPromise || force) {
    bootPromise = (async () => {
      try {
        if (!(await remoteAvailable(force))) return false;
        if (!(await ensureSession())) return false;
        if (!isServer()) await migrateAndPull();
        return true;
      } catch {
        return false;
      }
    })().then((ok) => {
      if (!ok) bootPromise = null; // 失败允许重试；成功才缓存
      return ok;
    });
  }
  return bootPromise;
}

/** 会话写穿：按 ownerId+modelId upsert（失败静默，本地副本仍在） */
export async function upsertSession(state: BuildSessionState): Promise<void> {
  try {
    const data = serializeSession(state);
    const existing = await pb()
      .collection("build_sessions")
      .getFirstListItem<Row & { id: string }>(`ownerId=${q(CURRENT_USER_ID)} && modelId=${q(state.modelId)}`, {
        requestKey: rk(),
      })
      .catch(() => null);
    if (existing) await pb().collection("build_sessions").update(existing.id, data);
    else await pb().collection("build_sessions").create(data);
  } catch {
    /* 弱网静默：本地存档不受影响 */
  }
}

/** 互动写穿：like/fav 行的创建或删除（失败静默） */
export async function syncInteraction(kind: "like" | "fav", postId: string, active: boolean): Promise<void> {
  try {
    const filter = `ownerId=${q(CURRENT_USER_ID)} && kind=${q(kind)} && postId=${q(postId)}`;
    const existing = await pb()
      .collection("user_interactions")
      .getFirstListItem<Row & { id: string }>(filter, { requestKey: rk() })
      .catch(() => null);
    if (active && !existing) {
      await pb().collection("user_interactions").create({ ownerId: CURRENT_USER_ID, kind, postId });
    } else if (!active && existing) {
      await pb().collection("user_interactions").delete(existing.id);
    }
  } catch {
    /* 弱网静默 */
  }
}

/** 一次性迁移 + 每次启动拉取（仅客户端执行） */
async function migrateAndPull(): Promise<void> {
  /* ① 一次性迁移：localStorage 存量用户数据 → 服务器（按 legacyId 幂等跳过） */
  if (!storageGet<boolean>(MIGRATION_KEY, false)) {
    const owned = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
    for (const m of owned) {
      try {
        if (!(await rowByLegacyId("owned_models", m.id))) {
          await pb().collection("owned_models").create(serializeOwnedModel(m));
        }
      } catch { /* 单行失败不阻塞其余 */ }
    }
    const virtuals = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []);
    for (const v of virtuals) {
      try {
        if (!(await rowByLegacyId("virtual_collectibles", v.id))) {
          await pb().collection("virtual_collectibles").create(serializeVirtual(v));
        }
      } catch { /* 同上 */ }
    }
    const sets = storageGet<CollectionSet[]>(storageKeys.userSets, []);
    for (const s of sets) {
      try {
        if (!(await rowByLegacyId("collection_sets", s.id))) {
          await pb().collection("collection_sets").create(serializeSet(s));
        }
      } catch { /* 同上 */ }
    }
    const posts = storageGet<Post[]>(storageKeys.localPosts, []);
    for (const p of posts) {
      try {
        if (p?.id && !(await rowByLegacyId("posts", p.id))) {
          await pb().collection("posts").create(serializePost(p));
        }
      } catch { /* 同上 */ }
    }
    const sessions = storageGet<BuildSessionState[]>(buildConfig.indexStorageKey, []);
    for (const s of sessions) await upsertSession(s);
    const likes = storageGet<string[]>(storageKeys.likedPosts, []);
    const favs = storageGet<string[]>(storageKeys.favoritedPosts, []);
    for (const id of likes) await syncInteraction("like", id, true);
    for (const id of favs) await syncInteraction("fav", id, true);
    storageSet(MIGRATION_KEY, true);
  }

  /* ② 每次启动拉取：其他设备产生的会话/互动 → 本地缓存（本地已有的不覆盖） */
  try {
    const rows = await listRows("build_sessions", `ownerId=${q(CURRENT_USER_ID)}`, "-updated");
    const remote = parseRows(buildSessionSchema, rows);
    if (remote.length) {
      const index = storageGet<BuildSessionState[]>(buildConfig.indexStorageKey, []);
      const known = new Set(index.map((s) => s.modelId));
      const fresh = remote.filter((s) => !known.has(s.modelId));
      for (const s of fresh) storageSet(buildConfig.sessionStoragePrefix + s.modelId, s);
      if (fresh.length) {
        storageSet(buildConfig.indexStorageKey, [...index, ...fresh].slice(0, 20));
      }
    }
  } catch { /* 拉取失败不影响本地数据 */ }
  try {
    const rows = await listRows("user_interactions", `ownerId=${q(CURRENT_USER_ID)}`);
    const likes = storageGet<string[]>(storageKeys.likedPosts, []);
    const favs = storageGet<string[]>(storageKeys.favoritedPosts, []);
    const lSet = new Set(likes);
    const fSet = new Set(favs);
    let lChanged = false;
    let fChanged = false;
    for (const r of rows) {
      const postId = typeof r.postId === "string" ? r.postId : "";
      if (!postId) continue;
      if (r.kind === "like" && !lSet.has(postId)) { likes.push(postId); lChanged = true; }
      if (r.kind === "fav" && !fSet.has(postId)) { favs.push(postId); fChanged = true; }
    }
    if (lChanged) storageSet(storageKeys.likedPosts, likes);
    if (fChanged) storageSet(storageKeys.favoritedPosts, favs);
  } catch { /* 同上 */ }
}

/* ---------- 包内导出（域文件消费；不进 index.ts 公开面） ---------- */

export { delay, mockReturn, result };
export type { Row };
export { q, withId, mergeById, rk, listRows, rowByLegacyId };
export { serializeOwnedModel, serializeVirtual, serializeSet, serializePost };
