/**
 * 评论互动（2026-11-30）：点赞 + 表情回应 —— comment_reactions 集合读写。
 *
 * 数据形态：一行 = 某人对某条评论的一次表态。
 *   emoji = ""   → 点赞（每人每评论最多一行）
 *   emoji = "❤️" → 表情回应（每人每评论每表情最多一行）
 *
 * 读取走服务端聚合口 GET /api/lemo/comment-engagement（评论互动评审修复）：
 *   服务端按评论和表情聚合，只回计数与本人状态。旧后端返回 404 时回退分页，
 *   其他读取错误由调用方保留现有状态并提示重试。
 *
 * 写入语义：
 *   - 未登录 / 远端不可达 → 抛中文错误，UI 就地提示，不假装成功；
 *   - 并发双击撞 UNIQUE → 视为「已表态」（与 follows 同款幂等）；
 *   - 服务端钩子校验评论存在且属于该帖、表情在白名单内（见 pb_hooks）。
 */
import { publicationTransport } from "../../edition/session";
import { requirePhone } from "@/lib/phoneGate";
import { internationalEdition, isPublicationId } from "@/lib/config";
import { isUniqueConflict, listRows, q, remoteBoot } from "../core";
import { pb, sessionUserId } from "../../pocketbase";
import type { CommentTarget } from "./comments";

/** 可用的表情回应（XHS 风格固定集；必须与 pb_hooks/commentreactions.pb.js 白名单一致） */
export const COMMENT_REACTIONS = ["❤️", "😂", "👍", "😮", "😢"] as const;

/** 单条评论的互动快照（likes 不含表情；reactions 按 emoji 计数；mine 标记本人表态过的表情） */
export interface CommentEngagement {
  likes: number;
  liked: boolean;
  reactions: Record<string, number>;
  mine: Record<string, boolean>;
}

export const EMPTY_COMMENT_ENGAGEMENT: CommentEngagement = {
  likes: 0,
  liked: false,
  reactions: {},
  mine: {},
};

interface EngagementPayload {
  ok?: boolean;
  counts?: Record<string, { likes?: number; reactions?: Record<string, number> }>;
  mine?: Record<string, { liked?: boolean; reactions?: string[] }>;
}

type EngagementRead<T> = { ok: true; data: T } | { ok: false };

/** 服务端聚合口（pb_hooks/commentreactions.pb.js）；commentId 可选 = 只回该条评论 */
async function readFromRoute(
  postId: string,
  commentId?: string
): Promise<Record<string, CommentEngagement>> {
  const qs = commentId
    ? `postId=${encodeURIComponent(postId)}&commentId=${encodeURIComponent(commentId)}`
    : `postId=${encodeURIComponent(postId)}`;
  const payload = await pb().send<EngagementPayload>(`/api/lemo/comment-engagement?${qs}`, {
    method: "GET",
    // 登录态就绪会重读留言，旧视图的请求可能晚到。由各自的视图丢弃过期结果。
    requestKey: null,
  });
  if (!payload || payload.ok !== true) throw new Error("engagement route unavailable");
  const out: Record<string, CommentEngagement> = {};
  const counts = payload.counts ?? {};
  for (const [commentId, c] of Object.entries(counts)) {
    out[commentId] = {
      likes: Number(c?.likes ?? 0),
      liked: false,
      reactions: { ...(c?.reactions ?? {}) },
      mine: {},
    };
  }
  for (const [commentId, m] of Object.entries(payload.mine ?? {})) {
    const cell = out[commentId] ?? { likes: 0, liked: false, reactions: {}, mine: {} };
    cell.liked = Boolean(m?.liked);
    for (const emoji of m?.reactions ?? []) cell.mine[emoji] = true;
    out[commentId] = cell;
  }
  return out;
}

/** 回退：客户端分页聚合（旧后端没有聚合口时仍能算对，遍历到最后一页为止） */
async function readByPaging(postId: string, commentId?: string): Promise<Record<string, CommentEngagement>> {
  const me = sessionUserId();
  const out: Record<string, CommentEngagement> = {};
  const PAGE = 200;
  const postFilter = `postId=${q(postId)}`;
  const filter = commentId ? `${postFilter} && commentId=${q(commentId)}` : postFilter;
  for (let page = 1; page <= 1000; page++) {
    const res = await pb()
      .collection("comment_reactions")
      .getList<{ ownerId?: string; commentId?: string; emoji?: string }>(page, PAGE, {
        filter,
        sort: "id",
        requestKey: null,
      });
    for (const r of res.items) {
      const commentId = String(r.commentId ?? "");
      if (!commentId) continue;
      const emoji = String(r.emoji ?? "");
      const cell = out[commentId] ?? { likes: 0, liked: false, reactions: {}, mine: {} };
      const byMe = Boolean(me) && String(r.ownerId ?? "") === me;
      if (!emoji) {
        cell.likes += 1;
        if (byMe) cell.liked = true;
      } else {
        cell.reactions[emoji] = (cell.reactions[emoji] ?? 0) + 1;
        if (byMe) cell.mine[emoji] = true;
      }
      out[commentId] = cell;
    }
    if (res.items.length < PAGE) break;
    // 到达硬上限仍未取完：抛错（交给上层回退/空态），不把部分结果当完整结果
    if (page === 1000) throw new Error("评论互动数据过大");
  }
  return out;
}

/** 路由是否「不存在」（旧后端）：只有这种情况才值得退回逐页读取 */
function isRouteMissing(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  return status === 404;
}

async function readDomesticEngagement(
  postId: string,
  commentId?: string
): Promise<EngagementRead<Record<string, CommentEngagement>>> {
  try {
    if (!postId || !(await remoteBoot())) return { ok: false };
    const data = await readFromRoute(postId, commentId).catch((err) => {
      if (!isRouteMissing(err)) throw err;
      return readByPaging(postId, commentId);
    });
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

/** 新评论只查境外聚合。旧评论保留原有互动，合并基线失败时交给页面重试。 */
async function readEngagement(
  postId: string, target: CommentTarget, commentId?: string,
): Promise<EngagementRead<Record<string, CommentEngagement>>> {
  if (internationalEdition && (isPublicationId(postId, target) || commentId?.startsWith("pubc_"))) {
    const transport = publicationTransport();
    if (!transport?.interactions || target !== "post") return { ok: false };
    try {
      const { publicationEngagement } = await import("../../edition/publication-interactions");
      const data = await publicationEngagement(transport, postId, commentId, COMMENT_REACTIONS);
      return { ok: true, data };
    } catch { return { ok: false }; }
  }
  if (!internationalEdition || (commentId && !commentId.startsWith("net_"))) {
    return readDomesticEngagement(postId, commentId);
  }
  try {
    const { discussionEngagement } = await import("@/lib/edition/discussion");
    const [old, data] = await Promise.all([
      commentId ? undefined : readDomesticEngagement(postId),
      discussionEngagement(postId, target, commentId),
    ]);
    if (old && !old.ok) return old;
    return { ok: true, data: { ...old?.data, ...data } };
  } catch {
    return { ok: false };
  }
}

/** 整帖互动基线。成功的空对象表示帖子没有任何互动。 */
export function getCommentEngagement(postId: string, target: CommentTarget = "post") {
  return readEngagement(postId, target);
}

/** 单条评论的权威快照。成功但无记录时返回零计数，以清除过期状态。 */
export async function getCommentEngagementOne(
  postId: string,
  commentId: string,
  target: CommentTarget = "post",
): Promise<EngagementRead<CommentEngagement>> {
  if (!commentId) return { ok: false };
  const result = await readEngagement(postId, target, commentId);
  if (!result.ok) return result;
  return { ok: true, data: result.data[commentId] ?? EMPTY_COMMENT_ENGAGEMENT };
}

/**
 * 切换一次表态（点赞 emoji="" / 表情 emoji=某字符）。
 * 服务端钩子会校验评论存在、属于该帖、表情白名单，非法请求 400 中文文案。
 * @returns true = 现在处于「已表态」；false = 已取消。
 */
export async function toggleCommentReaction(input: {
  target?: CommentTarget;
  postId: string;
  commentId: string;
  /** 不传 = 点赞；传 COMMENT_REACTIONS 之一 = 表情回应 */
  emoji?: string;
}): Promise<boolean> {
  if (internationalEdition && (isPublicationId(input.postId, input.target) || input.commentId.startsWith("pubc_"))) {
    const transport = publicationTransport();
    if (!transport?.interactions || (input.target ?? "post") !== "post") throw Error("此功能目前还不被支持");
    const { reactToPublicationComment } = await import("../../edition/publication-interactions");
    return reactToPublicationComment(transport, input.postId, input.commentId, input.emoji ?? "", COMMENT_REACTIONS);
  }
  const ownerId = sessionUserId();
  if (!ownerId) throw new Error("登录后才能点赞或发表情");
  if (internationalEdition && input.commentId.startsWith("net_")) {
    const { reactToComment } = await import("@/lib/edition/discussion");
    if (ownerId !== sessionUserId()) throw Error("账号已切换，请重新打开讨论");
    return reactToComment(input.commentId, input.emoji ?? "");
  }
  if (!(await remoteBoot())) throw new Error("服务器暂不可达，稍后再试");

  const emoji = input.emoji ?? "";
  const filter = `ownerId=${q(ownerId)} && commentId=${q(input.commentId)} && emoji=${q(emoji)}`;
  const existing = await listRows("comment_reactions", filter).catch(() => []);
  if (existing.length) {
    await pb().collection("comment_reactions").delete(String(existing[0].id));
    return false;
  }
  try {
    await requirePhone();
    await pb().collection("comment_reactions").create({
      ownerId,
      postId: input.postId,
      commentId: input.commentId,
      emoji,
    });
    return true;
  } catch (err) {
    // 并发双击/多端同时点：唯一索引兜底，已存在即视为已表态
    if (isUniqueConflict(err)) return true;
    throw err instanceof Error ? err : new Error("操作失败，请稍后重试");
  }
}
