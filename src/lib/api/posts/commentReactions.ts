/**
 * 评论互动（2026-11-30）：点赞 + 表情回应 —— comment_reactions 集合读写。
 *
 * 数据形态：一行 = 某人对某条评论的一次表态。
 *   emoji = ""   → 点赞（每人每评论最多一行）
 *   emoji = "❤️" → 表情回应（每人每评论每表情最多一行）
 *
 * 读取走服务端聚合口 GET /api/lemo/comment-engagement（评论互动评审修复）：
 *   旧实现用 listRows 每页 200 封顶，互动超过 200 行后计数与「我点过」会漏；
 *   现在由钩子分页遍历后只回 { commentId: { likes, reactions } } 与本人状态，
 *   详情页体积随评论数而不是互动行数增长。路由不可用（旧后端/未重启）时
 *   回退客户端分页聚合，仍保证 200 行以上正确。
 *
 * 写入语义：
 *   - 未登录 / 远端不可达 → 抛中文错误，UI 就地提示，不假装成功；
 *   - 并发双击撞 UNIQUE → 视为「已表态」（与 follows 同款幂等）；
 *   - 服务端钩子校验评论存在且属于该帖、表情在白名单内（见 pb_hooks）。
 */
import { isUniqueConflict, listRows, q, remoteBoot } from "../core";
import { pb, sessionUserId } from "../../pocketbase";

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
async function readByPaging(postId: string): Promise<Record<string, CommentEngagement>> {
  const me = sessionUserId();
  const out: Record<string, CommentEngagement> = {};
  const PAGE = 200;
  for (let page = 1; page <= 1000; page++) {
    const res = await pb()
      .collection("comment_reactions")
      .getList<{ ownerId?: string; commentId?: string; emoji?: string }>(page, PAGE, {
        filter: `postId=${q(postId)}`,
        sort: "id",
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

/**
 * 拉全帖评论互动并按 commentId 聚合。
 * @returns commentId → 互动快照；离线/失败返回空对象（不阻塞评论区）。
 *
 * 回退纪律（评审第二轮 P2）：**只有 404（后端没有这条路由）才退回逐页读取**；
 * 503（服务端明确拒绝高成本读取）或网络错误时直接返回空/抛错，不再用 1000 次
 * 分页请求继续加压。
 */
export async function getCommentEngagement(postId: string): Promise<Record<string, CommentEngagement>> {
  if (!postId || !(await remoteBoot())) return {};
  try {
    return await readFromRoute(postId);
  } catch (err) {
    if (!isRouteMissing(err)) return {};
    try {
      return await readByPaging(postId);
    } catch {
      return {};
    }
  }
}

/**
 * 单条评论的权威计数（写入成功后校正：不依赖本地增量，避免并发/慢网下总数偏差）。
 * 路由不可用或失败时返回 null，调用方保留本地乐观值。
 */
export async function getCommentEngagementOne(
  postId: string,
  commentId: string
): Promise<CommentEngagement | null> {
  if (!postId || !commentId || !(await remoteBoot())) return null;
  try {
    const map = await readFromRoute(postId, commentId);
    return map[commentId] ?? null;
  } catch {
    return null;
  }
}

/**
 * 切换一次表态（点赞 emoji="" / 表情 emoji=某字符）。
 * 服务端钩子会校验评论存在、属于该帖、表情白名单，非法请求 400 中文文案。
 * @returns true = 现在处于「已表态」；false = 已取消。
 */
export async function toggleCommentReaction(input: {
  postId: string;
  commentId: string;
  /** 不传 = 点赞；传 COMMENT_REACTIONS 之一 = 表情回应 */
  emoji?: string;
}): Promise<boolean> {
  const ownerId = sessionUserId();
  if (!ownerId) throw new Error("登录后才能点赞或发表情");
  if (!(await remoteBoot())) throw new Error("服务器暂不可达，稍后再试");

  const emoji = input.emoji ?? "";
  const filter = `ownerId=${q(ownerId)} && commentId=${q(input.commentId)} && emoji=${q(emoji)}`;
  const existing = await listRows("comment_reactions", filter).catch(() => []);
  if (existing.length) {
    await pb().collection("comment_reactions").delete(String(existing[0].id));
    return false;
  }
  try {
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
