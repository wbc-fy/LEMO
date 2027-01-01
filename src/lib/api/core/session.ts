import { buildConfig } from "@/lib/config";
import { sharedAccount } from "./site-routing";
import { ensureSession, toolPb, toolOwner, isServer, pb, remoteAvailable, sessionUserId } from "../../pocketbase";
import { interactionSession, observeInteractionSession, syncInteraction } from "./interaction-sync";
import type { BuildSessionState } from "../../types";
import { listRows, q, rk } from "./records";
import { mergeSessions, sessionKeys } from "@lemo/assembly/sessions";
import { serializeSession } from "./serializers";
import type { Row } from "./records";
import type { InteractionKind } from "../interaction-storage";
import { storageGet, storageSet } from "../../utils";
import { buildSessionSchema, parseRows } from "../../schemas";

/* ---------- 远程启动：探测 → 登录 → 迁移/拉取 ---------- */
let bootOwner: string | null = null;

let bootPromise: Promise<boolean> | null = null;

/**
 * 远程启动（幂等，可被任意 API 调用触发）：健康探测 → 进入远程模式。
 * 读不依赖会话（公开数据匿名可读，登出态也能浏览广场/帖子/公开主页）；
 * 仅客户端在有会话时做一次性迁移 + 拉取（需要归属身份），服务端不碰会话防 SSR 单例污染。
 * 返回是否进入远程模式；失败不缓存（下次调用重新探测，后端晚启动也能自动接入）。
 */
export function remoteBoot(force = false): Promise<boolean> {
  // 配对票据验证完成会同步触发 SDK 监听。先确定归属再建立启动任务，
  // 避免匿名和登录两条启动链同时拉取同一份预拼装存档。
  if (sharedAccount && !isServer() && !sessionUserId()) {
    return ensureSession().then(() => startBoot(force), () => false);
  }
  return startBoot(force);
}

function startBoot(force: boolean): Promise<boolean> {
  const account = isServer() ? null : sessionUserId();
  if (!bootPromise || force || account !== bootOwner) {
    bootOwner = account;
    const current: Promise<boolean> = (async () => {
      try {
        if (!(await remoteAvailable(force))) return false;
        if (!isServer()) {
          // 客户端：确保会话（首访自动演示登录 / 真实账号复用持久化；登出态返回 null），
          // 有会话才迁移+拉取（写/归属相关一律需要身份）
          await ensureSession();
          await observeInteractionSession();
          const owner = sessionUserId();
          if (owner) {
            if (bootOwner === account) bootOwner = owner;
            // 已完成的账号不加载旧版序列化和查重逻辑。分包加载失败留到下次启动。
            if (!sharedAccount && !storageGet("lemo.migrated.v1", false) && storageGet<string[] | null>("lemo.migrated.v2:" + owner, null)?.length !== 0) {
              await import("./legacy-migration").then(m => m.migrateLocalData(owner)).catch(() => {});
            }
            // 首次迁移仍需完成。预拼装存档不参与身份、帖子或展柜读取。
            if (sessionUserId() === owner) void pullBuildSessions(owner);
          }
        }
        return true;
      } catch {
        return false;
      }
    })();
    bootPromise = current;
    void current.then(ok => { if (!ok && bootPromise === current) bootPromise = null; });
  }
  return bootPromise;
}

/** 会话写穿：按 ownerId+modelId upsert（失败静默，本地副本仍在）。
 *  批次5④：build_sessions 已加 UNIQUE(ownerId,modelId)（迁移 1792528004）——
 *  get-then-create 非原子，并发双写（多标签页/fire-and-forget）都查无行同去
 *  create 时输家撞 400 → 重查转 update 重试一次（幂等收敛，照 toggleFollow 先例）。 */
export async function upsertSession(state: BuildSessionState, account: string): Promise<void> {
  try {
    if (!account || sessionUserId() !== account) return;
    const owner = sharedAccount ? toolOwner(account) : account;
    const active = () => sessionUserId() === account && (!sharedAccount || toolOwner(account) === owner);
    const filter = `ownerId=${q(owner)} && modelId=${q(state.modelId)}`;
    const data = serializeSession(state);
    if (sharedAccount) data.ownerId = owner;
    const client = sharedAccount ? toolPb() : pb();
    const existing = await client
      .collection("build_sessions")
      .getFirstListItem<Row & { id: string }>(filter, { requestKey: rk() })
      .catch(() => null);
    if (!active()) return;
    if (existing) {
      await client.collection("build_sessions").update(existing.id, data);
    } else {
      try {
        await client.collection("build_sessions").create(data);
      } catch {
        // UNIQUE 竞态兜底：对手先插入成功 → 重查其行转 update
        if (!active()) return;
        const raced = await client
          .collection("build_sessions")
          .getFirstListItem<Row & { id: string }>(filter, { requestKey: rk() })
          .catch(() => null);
        if (raced && active()) await client.collection("build_sessions").update(raced.id, data);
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

/** 只合并当前账号缺少的进度。网络返回前切号或本地保存均以当前状态为准。 */
async function pullBuildSessions(owner: string): Promise<void> {
  try {
    const rows = await listRows("build_sessions", `ownerId=${q(sharedAccount ? toolOwner(owner) : owner)}`, "-updated");
    if (sessionUserId() !== owner) return;
    const remote = parseRows(buildSessionSchema, rows);
    if (remote.length) {
      const keys = sessionKeys(owner, buildConfig);
      const local = storageGet<BuildSessionState[]>(keys.index, []);
      const { fresh, index } = mergeSessions(local, remote, id => !!storageGet(keys.file(id), null));
      for (const s of fresh) storageSet(keys.file(s.modelId), s);
      if (fresh.length) {
        storageSet(keys.index, index);
        window.dispatchEvent(new Event("lemo:build-sessions"));
      }
    }
  } catch { /* 拉取失败不影响本地数据 */ }
}
