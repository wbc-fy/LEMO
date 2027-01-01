import { buildConfig } from "@/lib/config";
import { sharedAccount } from "./site-routing";
import { ensureSession, toolPb, toolOwner, isServer, pb, remoteAvailable, sessionUserId } from "../../pocketbase";
import { interactionSession, observeInteractionSession, syncInteraction } from "./interaction-sync";
import type { BuildSessionState } from "../../types";
import { listPage, q, rk } from "./records";
import { mergeSessions, recentSessions, sessionKeys, version } from "@lemo/assembly/sessions";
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
  if (account && typeof window !== "undefined") {
    window.addEventListener?.("online", reconnectSessions);
    window.addEventListener?.("focus", refreshBuildSessions);
  }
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
            if (sessionUserId() === owner) void syncBuildSessions(owner);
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

/** 会话仅按归属和型号写入。只有明确不存在才创建，查询失败保留待同步记录。 */
export async function upsertSession(state: BuildSessionState, account: string): Promise<void> {
  await writeSession(state, account);
}

// 同一版本可能由两台离线设备分别生成。仅持久化字段一致才是回执丢失。
function sameSession(a: BuildSessionState | null, b: BuildSessionState) {
  return !!a && a.modelId === b.modelId &&
    (a.updatedAt === b.updatedAt || (Number.isFinite(version(a)) && version(a) === version(b))) &&
    a.stepIndex === b.stepIndex && a.speed === b.speed && a.mode === b.mode &&
    (a.layout || "linear") === (b.layout || "linear") &&
    (a.completedAt || "") === (b.completedAt || "") &&
    JSON.stringify(a.stepOrder ?? []) === JSON.stringify(b.stepOrder ?? []) &&
    JSON.stringify(a.skippedStepIds ?? []) === JSON.stringify(b.skippedStepIds ?? []);
}

async function writeSession(state: BuildSessionState, account: string): Promise<boolean> {
  try {
    if (!account || sessionUserId() !== account) return false;
    const owner = sharedAccount ? toolOwner(account) : account;
    const active = () => sessionUserId() === account && (!sharedAccount || toolOwner(account) === owner);
    const filter = `ownerId=${q(owner)} && modelId=${q(state.modelId)}`;
    const data = serializeSession(state);
    if (sharedAccount) data.ownerId = owner;
    const client = (sharedAccount ? toolPb() : pb()).collection("build_sessions");
    const lookup = () => client.getFirstListItem<Row & { id: string }>(filter, { requestKey: rk() })
      .catch(error => { if (error?.status !== 404) throw error; return null; });
    let existing = await lookup();
    if (!active()) return false;
    if (!existing) {
      try {
        await client.create(data);
        return active();
      } catch {
        // 另一设备可能已经插入，重读后同样比较版本。
        if (!active()) return false;
        existing = await lookup();
        if (!existing || !active()) return false;
      }
    }
    const cloud = buildSessionSchema.safeParse(existing);
    if (cloud.success && Number.isFinite(version(cloud.data)) && version(cloud.data) >= version(state)) {
      // 对端先提交，或者上一次请求成功但回包丢失。只替换仍对应本次提交的本机档。
      const keys = sessionKeys(account, buildConfig);
      const current = storageGet<BuildSessionState | null>(keys.file(state.modelId), null);
      if (!sameSession(current, state)) return false;
      if (version(cloud.data) === version(state)) {
        if (sameSession(cloud.data, state)) return true;
        // 保留本机活动档及待同步标记，重启仍从这里继续。下次编辑再生成新版本。
        if (storageSet(keys.file(state.modelId) + ":conflict", state))
          window.dispatchEvent(new Event("lemo:build-sessions"));
        return false;
      }
      // 保留最近一份未上传的冲突快照，不能在设备时钟偏差时直接丢掉用户操作。
      const file = keys.file(state.modelId);
      if (!storageSet(file + ":conflict", state)) return false;
      if (!storageSet(file, cloud.data)) return false;
      const index = storageGet<BuildSessionState[]>(keys.index, []);
      storageSet(keys.index, recentSessions(index, cloud.data));
      const pending = pendingIds(keys.pending);
      pending.delete(state.modelId);
      storageSet(keys.pending, [...pending]);
      window.dispatchEvent(new Event("lemo:build-sessions"));
      return true;
    }
    await client.update(existing.id, data);
    return active();
  } catch {
    return false;
  }
}

export async function syncSessionInteraction(kind: InteractionKind, postId: string, active: boolean, ownerId: string): Promise<boolean> {
  if (!(await remoteBoot()) || interactionSession?.ownerId !== ownerId) return false;
  await interactionSession.ready;
  return syncInteraction(kind, postId, active, ownerId);
}

// 独立待同步清单不能截断为最近 20 条。每款串行，连续编辑只补传最新快照。
const running = new Map<string, Promise<void>>();
function pendingIds(key: string) {
  const ids = storageGet<unknown>(key, []);
  return new Set<string>(Array.isArray(ids) ? ids.filter(id => typeof id === "string" && id.length > 0) : []);
}

export function queueBuildSession(owner: string, state: BuildSessionState, stored: boolean, requireQueue = false) {
  const { pending } = sessionKeys(owner, buildConfig);
  const queued = stored && storageSet(pending, [...pendingIds(pending).add(state.modelId)]);
  if (requireQueue && !queued) return false;
  // 隐私模式或本机配额耗尽时仍保留原有的联网直传机会。
  void remoteBoot().then(ok => {
    if (ok) return queued ? flushSession(owner, state.modelId) : upsertSession(state, owner);
  });
  return queued;
}

function flushSession(owner: string, modelId: string) {
  const keys = sessionKeys(owner, buildConfig);
  const key = keys.file(modelId);
  const current = running.get(key);
  if (current) return current;
  async function flush() {
    while (sessionUserId() === owner && pendingIds(keys.pending).has(modelId)) {
      const state = storageGet<BuildSessionState | null>(key, null);
      if (!state || state.modelId !== modelId) return;
      const saved = await writeSession(state, owner);
      if (sessionUserId() !== owner) return;
      if (!sameSession(storageGet<BuildSessionState | null>(key, null), state)) continue;
      if (!saved) return;
      const pending = pendingIds(keys.pending);
      pending.delete(modelId);
      storageSet(keys.pending, [...pending]);
      return;
    }
  }
  const job = flush().finally(() => running.delete(key));
  running.set(key, job);
  return job;
}

function reconnectSessions() {
  if (sessionUserId()) void remoteBoot(true);
}

export function refreshBuildSessions() {
  const owner = sessionUserId();
  if (owner) void remoteBoot().then(ok => { if (ok && owner === sessionUserId()) return syncBuildSessions(owner); });
}

const pulls = new Map<string, Promise<void>>();
function syncBuildSessions(owner: string) {
  const existing = pulls.get(owner);
  if (existing) return existing;
  const job = pullBuildSessions(owner).finally(() => pulls.delete(owner));
  pulls.set(owner, job);
  return job;
}

async function pullBuildSessions(owner: string): Promise<void> {
  try {
    const identity = sharedAccount ? toolOwner(owner) : owner;
    const rows: Row[] = [];
    for (let page = 1; ; page++) {
      const batch = await listPage("build_sessions", page, 200, { filter: `ownerId=${q(identity)}`, sort: "-updated,id" });
      if (sessionUserId() !== owner || (sharedAccount && toolOwner(owner) !== identity)) return;
      rows.push(...batch.items);
      if (!batch.items.length || !(page < batch.totalPages)) break;
    }
    const remote = parseRows(buildSessionSchema, rows);
    const keys = sessionKeys(owner, buildConfig);
    const local = storageGet<BuildSessionState[]>(keys.index, []);
    const pending = pendingIds(keys.pending);
    const { fresh, index } = mergeSessions(local, remote, id => storageGet<BuildSessionState | null>(keys.file(id), null), pending);
    if (fresh.length) {
      for (const s of fresh) storageSet(keys.file(s.modelId), s);
      storageSet(keys.index, index);
      window.dispatchEvent(new Event("lemo:build-sessions"));
    }
    for (const id of pending) await flushSession(owner, id);
  } catch { /* 下次启动、联网或回到前台时重试 */ }
}
