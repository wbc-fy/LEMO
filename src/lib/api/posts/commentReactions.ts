/**
 * 评论互动（2026-11-30）：点赞 + 表情回应 —— comment_reactions 集合读写。
 *
 * 数据形态：一行 = 某人对某条评论的一次表态。
 *   emoji = ""   → 点赞（每人每评论最多一行）
 *   emoji = "❤️" → 表情回应（每人每评论每表情最多一行）
 * 计数在读取侧按 postId 聚合：详情页一次拉全帖互动，评论列表按 commentId 取用，
 * 不引入 comments 计数列与自增钩子（少一套写路径，也就少一处并发口径）。
 *
 * 语义边界：
 *   - 未登录 / 远端不可达 → 抛中文错误，UI 就地提示，不假装成功；
 *   - 并发双击撞 UNIQUE → 视为「已表态」，与 follows 的幂等处理同款；
 *   - 读失败静默空（评论照常展示，只是暂时看不到别人的点赞/表情）。
 */
import { isUniqueConflict, listRows, q, remoteBoot } from "../core";
import { pb, sessionUserId } from "../../pocketbase";

/** 可用的表情回应（XHS 风格固定集；emoji 字符属于内容，不违反「图标不用系统 emoji」纪律） */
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

/**
 * 拉全帖评论互动并按 commentId 聚合。
 * @returns commentId → 互动快照；离线/失败返回空对象（不阻塞评论区）。
 */
export async function getCommentEngagement(postId: string): Promise<Record<string, CommentEngagement>> {
  if (!postId || !(await remoteBoot())) return {};
  try {
    const rows = await listRows("comment_reactions", `postId=${q(postId)}`);
    const me = sessionUserId();
    const out: Record<string, CommentEngagement> = {};
    for (const r of rows) {
      const commentId = String(r.commentId ?? "");
      if (!commentId) continue;
      const emoji = String(r.emoji ?? "");
      const cell =
        out[commentId] ?? { likes: 0, liked: false, reactions: {}, mine: {} };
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
    return out;
  } catch {
    return {};
  }
}

/**
 * 切换一次表态（点赞 emoji="" / 表情 emoji=某字符）。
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
