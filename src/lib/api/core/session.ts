import { ensureSession, isServer, pb, remoteAvailable, sessionUserId } from "../../pocketbase";
import { interactionSession, observeInteractionSession, syncInteraction } from "./interaction-sync";
import type { BuildSessionState, CollectionSet, OwnedModel, Post, VirtualCollectible } from "../../types";
import { listRows, q, rk, rowByLegacyId } from "./records";
import { currentOwnerId } from "./identity";
import {
  serializeNewPost,
  serializeOwnedModel,
  serializeSession,
  serializeSet,
  serializeVirtual,
} from "./serializers";
import type { Row } from "./records";
import type { InteractionKind } from "../interaction-storage";
import { storageGet, storageSet } from "../../utils";
import { buildConfig, storageKeys } from "../../config";
import { buildSessionSchema, parseRows } from "../../schemas";

/* ---------- 远程启动：探测 → 登录 → 迁移/拉取 ---------- */
const MIGRATION_KEY = "lemo.migrated.v1";

let bootPromise: Promise<boolean> | null = null;

/**
 * 远程启动（幂等，可被任意 API 调用触发）：健康探测 → 进入远程模式。
 * 读不依赖会话（公开数据匿名可读，登出态也能浏览广场/帖子/公开主页）；
 * 仅客户端在有会话时做一次性迁移 + 拉取（需要归属身份），服务端不碰会话防 SSR 单例污染。
 * 返回是否进入远程模式；失败不缓存（下次调用重新探测，后端晚启动也能自动接入）。
 */
export function remoteBoot(force = false): Promise<boolean> {
  if (!bootPromise || force) {
    bootPromise = (async () => {
      try {
        if (!(await remoteAvailable(force))) return false;
        if (!isServer()) {
          // 客户端：确保会话（首访自动演示登录 / 真实账号复用持久化；登出态返回 null），
          // 有会话才迁移+拉取（写/归属相关一律需要身份）
          await ensureSession();
          await observeInteractionSession();
          const owner = sessionUserId();
          if (owner) {
            await migrateLocalData();
            // 首次迁移仍需完成。预拼装存档不参与身份、帖子或展柜读取。
            if (sessionUserId() === owner) void pullBuildSessions(owner);
          }
        }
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

/** 会话写穿：按 ownerId+modelId upsert（失败静默，本地副本仍在）。
 *  批次5④：build_sessions 已加 UNIQUE(ownerId,modelId)（迁移 1792528004）——
 *  get-then-create 非原子，并发双写（多标签页/fire-and-forget）都查无行同去
 *  create 时输家撞 400 → 重查转 update 重试一次（幂等收敛，照 toggleFollow 先例）。 */
export async function upsertSession(state: BuildSessionState): Promise<void> {
  const filter = `ownerId=${q(currentOwnerId())} && modelId=${q(state.modelId)}`;
  try {
    const data = serializeSession(state);
    const existing = await pb()
      .collection("build_sessions")
      .getFirstListItem<Row & { id: string }>(filter, { requestKey: rk() })
      .catch(() => null);
    if (existing) {
      await pb().collection("build_sessions").update(existing.id, data);
    } else {
      try {
        await pb().collection("build_sessions").create(data);
      } catch {
        // UNIQUE 竞态兜底：对手先插入成功 → 重查其行转 update
        const raced = await pb()
          .collection("build_sessions")
          .getFirstListItem<Row & { id: string }>(filter, { requestKey: rk() })
          .catch(() => null);
        if (raced) await pb().collection("build_sessions").update(raced.id, data);
      }
    }
  } catch {
    /* 弱网静默：本地存档不受影响 */
  }
}

export async function syncSessionInteraction(kind: InteractionKind, postId: string, active: boolean, ownerId: string): Promise<boolean> {
  if (!(await remoteBoot()) || interactionSession?.ownerId !== ownerId) return false;
  await interactionSession.ready;
  return syncInteraction(kind, postId, active, ownerId);
}

/** 一次性迁移（仅客户端执行） */
async function migrateLocalData(): Promise<void> {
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
          // serializeNewPost：缺 status 的行在新读规则下对所有人不可见（迁移 1793132800）
          await pb().collection("posts").create(serializeNewPost(p));
        }
      } catch { /* 同上 */ }
    }
    const sessions = storageGet<BuildSessionState[]>(buildConfig.indexStorageKey, []);
    for (const s of sessions) await upsertSession(s);
    storageSet(MIGRATION_KEY, true);
  }
}

/** 只合并当前账号缺少的进度。网络返回前切号或本地保存均以当前状态为准。 */
async function pullBuildSessions(owner: string): Promise<void> {
  try {
    const rows = await listRows("build_sessions", `ownerId=${q(owner)}`, "-updated");
    if (sessionUserId() !== owner) return;
    const remote = parseRows(buildSessionSchema, rows);
    if (remote.length) {
      const index = storageGet<BuildSessionState[]>(buildConfig.indexStorageKey, []);
      const known = new Set(index.map((s) => s.modelId));
      const fresh = remote.filter((s) => !known.has(s.modelId) && !storageGet(buildConfig.sessionStoragePrefix + s.modelId, null));
      for (const s of fresh) storageSet(buildConfig.sessionStoragePrefix + s.modelId, s);
      if (fresh.length) {
        storageSet(buildConfig.indexStorageKey, [...index, ...fresh].slice(0, 20));
        window.dispatchEvent(new Event("lemo:build-sessions"));
      }
    }
  } catch { /* 拉取失败不影响本地数据 */ }
}
