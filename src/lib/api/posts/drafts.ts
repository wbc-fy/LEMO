import { readTagKey } from "../../siteTags";
import { featureFlags, internationalEdition, storageKeys } from "../../config";
import { pb, persistedUserId } from "../../pocketbase";
import { currentOwnerId, remoteBoot, rk, rowByLegacyId, serializeDraftPost, serializePost } from "../core";
import type { Post, PostDraftSnapshot } from "../../types";
import { storageGet, storageRemove, storageSet } from "../../utils";
import { deletePost } from "./publishing";

/* ---------- 发帖自动草稿（批次14：不明原因退出兜底，用户定调「本机快照 + 服务器草稿双写」） ----------
   两层兜底各防各的事故：
   - **本机快照**（防抖 1.5s 写）防「打字打到一半就没了」——崩溃/杀进程时 pagehide
     经常不触发，只有边写边存才兜得住；图片刻意不进（见 types.ts PostDraftSnapshot）。
   - **服务器草稿行**（防抖 20s upsert，status=draft）防「换设备/清了缓存」，并让
     内容真的出现在草稿箱里；它是尽力而为的第二层，失败只降级成「仅存本机」。
   总开关 featureFlags.postDraftAutosave=false → 两层全部停写，读也读不到。 */

/** 本机快照完整键（按 uid 分键，换账号不串味） */
function postDraftKey(ownerId: string): string {
  return `${storageKeys.postDraftPrefix}${ownerId}`;
}

/**
 * 自动草稿用的身份（发布页与草稿箱必须算出同一个值）。
 * 持久化会话 id 优先——`currentOwnerId()` 在 `pb()` 尚未被调用过时只会给出演示
 * 兜底 id，那样发布页把草稿存进 A 键、草稿箱去读 B 键，用户看到的就是一条
 * "明明写了却没存下来"的草稿（本函数存在的唯一理由）。
 */
export function postDraftOwnerId(): string {
  return persistedUserId() ?? currentOwnerId();
}

/** 读本机快照：字段一律防御性收窄（草稿箱表单草稿同款），坏数据按无草稿处理；
 *  标题与正文都空 = 没什么可恢复的，直接当没有（否则空壳提示会一直挂着） */
export function readPostDraft(ownerId: string): PostDraftSnapshot | null {
  if (!ownerId || !featureFlags.postDraftAutosave) return null;
  const raw = storageGet<Record<string, unknown> | null>(postDraftKey(ownerId), null);
  if (!raw || typeof raw !== "object") return null;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const legacyId = text(raw.legacyId);
  const title = text(raw.title);
  const content = text(raw.content);
  if (!legacyId || (!title.trim() && !content.trim())) return null;
  const coverIdx = typeof raw.coverIdx === "number" ? Math.trunc(raw.coverIdx) : 0;
  return {
    legacyId,
    title,
    content,
    dest: text(raw.dest) || "发现",
    category: text(raw.category),
    ...(Array.isArray(raw.siteTags) ? { siteTags: raw.siteTags.filter(key => typeof key === "string" && readTagKey(key)).slice(0, 23) } : {}),
    ...(text(raw.kitId) ? { kitId: text(raw.kitId) } : {}),
    coverIdx: coverIdx >= 0 ? coverIdx : 0,
    savedAt: text(raw.savedAt),
    serverDraft: raw.serverDraft === true,
  };
}

/** 写本机快照，返回结果供发布页显示真实状态。 */
export function writePostDraft(ownerId: string, snap: PostDraftSnapshot): boolean {
  if (!ownerId || !featureFlags.postDraftAutosave) return false;
  return storageSet(postDraftKey(ownerId), snap);
}

/** 清本机快照（提交成功、或用户主动「丢弃草稿」时） */
export function clearPostDraft(ownerId: string): void {
  if (!ownerId) return;
  storageRemove(postDraftKey(ownerId));
}

/**
 * 把当前填写内容落成**服务器草稿行**（status=draft，只有作者读得到）。三条语义
 * 都是「不破坏既有状态」的守门：
 * - 查无行 → 建行（serializeDraftPost；敏感词会被 moderation 的 create 钩子 400 拒掉，
 *   返回 error 交调用方降级到「仅本机」，**不重试**——自动保存刷屏比丢一轮更糟）；
 * - 已有行且 status=draft → 只更新正文列（serializePost 白名单不含 status/计数，
 *   这次写入既不可能把草稿推上公开、也不可能把它送进审核）；
 * - 已有行但状态不是 draft（published/pending/removed）→ **整笔跳过**：编辑一篇
 *   已发布的帖子时，半截内容绝不能被自动写进线上帖（那等于把草稿公开）。
 * 离线/游客返回 ok:false——本机快照才是兜底，本函数是第二层。
 */
export async function saveDraftPost(post: Post): Promise<{ ok: boolean; error?: string }> {
  if (!featureFlags.postDraftAutosave) return { ok: false, error: "自动草稿已关闭" };
  if (internationalEdition) {
    if (!post.id.startsWith("intl_")) return { ok: false, error: "旧稿仅在本机暂存" };
    try { return await (await import("../../edition/publications")).savePublicationDraft(post); }
    catch { return { ok: false, error: "服务器草稿未保存，请保留本机草稿" }; }
  }
  if (!(await remoteBoot())) return { ok: false, error: "服务器暂不可达" };
  try {
    const existing = await rowByLegacyId("posts", post.id);
    if (existing) {
      const st = typeof existing.status === "string" ? existing.status : "";
      if (st !== "draft") return { ok: false, error: "目标不是草稿，未写入服务器" };
      // 计数同 savePost 剥离：likes/views 是服务端权威（自动草稿不该带陈旧快照回写）
      const { likes: _likes, views: _views, ...body } = serializePost(post);
      await pb().collection("posts").update(existing.id, body, { requestKey: rk() });
      return { ok: true };
    }
    await pb().collection("posts").create(serializeDraftPost(post), { requestKey: rk() });
    return { ok: true };
  } catch (err) {
    const status = typeof (err as { status?: number }).status === "number" ? (err as { status: number }).status : 0;
    const raw = err instanceof Error && err.message ? err.message : "";
    // 会话失效时 PB 只回英文 "Failed to create record."——原样抛给用户没有信息量，
    // 翻译成真实后果（草稿没上服务器、只有本机那份）；敏感词那类服务端中文消息照原样给
    return {
      ok: false,
      error: status === 400 && raw ? raw : status === 401 ? "登录状态已失效" : raw || "服务器未接受这条草稿",
    };
  }
}

/** 服务器上是否确有这条草稿（发布页恢复时决定「本机回填」还是「切编辑态」）。
 *  游客/他人读到的是 200-空 → false，不会把一个不存在的编辑目标塞进 URL */
export async function isDraftOnServer(legacyId: string): Promise<boolean> {
  if (!legacyId || !featureFlags.postDraftAutosave) return false;
  if (internationalEdition) {
    try { return (await (await import("../../edition/publications")).inspectPublication(legacyId))?.status === "draft"; }
    catch { return false; }
  }
  if (!(await remoteBoot())) return false;
  try {
    const row = await rowByLegacyId("posts", legacyId);
    if (!row) return false;
    return typeof row.status === "string" ? row.status === "draft" : false;
  } catch {
    return false;
  }
}

/** 发布成功后清理影子草稿行（作者自删=硬删，与草稿箱「删除」同一条路）。
 *  失败静默：最坏是草稿箱里多留一条内容相同的「未提交」，用户能自己删——反过来
 *  （先删后发）一旦发布被敏感词拦下，就把用户唯一的草稿整个丢了。 */
export async function dropServerDraft(legacyId: string): Promise<void> {
  if (!legacyId) return;
  try {
    if (internationalEdition) {
      const owner = persistedUserId();
      await (await import("../../edition/publications")).removePublication(legacyId, owner, true);
      return;
    }
    await deletePost(legacyId);
  } catch { /* 静默：影子草稿滞留不影响新帖已发布 */ }
}
