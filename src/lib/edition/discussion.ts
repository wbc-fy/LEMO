import { listRowsByIds, mapUserRow } from "@/lib/api/core";
import type { CommentTarget } from "@/lib/api/posts/comments";
import type { CommentEngagement } from "@/lib/api/posts/commentReactions";
import { FORUM_USER_FIELDS } from "@/lib/forumProjection";
import type { PostComment } from "@/lib/types";
import { communitySubject, internationalCall, resolvePeople } from "@/lib/edition/session";

type DiscussionRow = {
  id: number;
  author: string;
  body: string;
  created: number;
  parent: string;
  replyTo: string;
  status: "published" | "pending";
};

// 社区编号只在页面内使用，不把回复对象的国内账号、昵称、头像写进境外评论。
export type DiscussionComment = PostComment & { communityAuthor?: string; pendingReview?: boolean };

function commentNumber(id: string) {
  const number = Number(id.slice(4));
  if (!Number.isSafeInteger(number) || number < 1 || id !== "net_" + number) throw Error("评论编号无效");
  return number;
}

export async function discussionPage(kind: CommentTarget, target: string, page: number, perPage: number) {
  const { items, totalItems } = await internationalCall<{ items: DiscussionRow[]; totalItems: number }>(
    "/v1/discussion", { kind, target, page, perPage },
  );
  if (!items.length) return { items: [], totalItems };
  const subjects = [...new Set(items.flatMap(row => [row.author, row.replyTo]).filter(Boolean))];
  const ids = await resolvePeople(subjects, "toDomestic");
  // 只用已授权的人员编号取公开资料。未开放映射的作者保留匿名占位。
  const people = await listRowsByIds("users", Object.values(ids), FORUM_USER_FIELDS);
  const profiles = new Map(people.map(row => [String(row.id), mapUserRow(row)]));
  const comments = items.map((row): DiscussionComment => {
    const author = profiles.get(ids[row.author]);
    const id = "net_" + row.id;
    return {
      id, rowId: id, targetType: kind, authorId: ids[row.author], communityAuthor: row.author,
      authorName: author?.name || "社区用户", authorAvatar: author?.avatar, authorHandle: author?.handle,
      text: row.body, time: new Date(row.created).toISOString(), pendingReview: row.status === "pending",
      parentId: row.parent.startsWith("old_") ? row.parent.slice(4) : row.parent && "net_" + row.parent,
      replyToHandle: profiles.get(ids[row.replyTo])?.handle,
    };
  });
  return { items: comments, totalItems };
}

export async function sendReply(kind: CommentTarget, target: string, body: string, parentId: string, replyTo = "") {
  if (!communitySubject()) throw Error("请先登录国际版");
  const parent = parentId.startsWith("net_") ? String(commentNumber(parentId)) : parentId && "old_" + parentId;
  const result = await internationalCall<{ id: number }>("/v1/reply", { kind, target, body, parent, replyTo });
  return "net_" + result.id;
}

export async function withdrawComment(id: string) {
  await internationalCall("/v1/remove", { kind: "comment", target: commentNumber(id) });
}

export async function discussionEngagement(target: string, kind: CommentTarget, id?: string) {
  if (!communitySubject()) return {};
  const query = id ? { target, comment: commentNumber(id) } : { target, kind };
  const { items } = await internationalCall<{ items: Record<string, CommentEngagement> }>("/v1/engagement", query);
  return Object.fromEntries(Object.entries(items).map(([key, value]) => ["net_" + key, value]));
}

export async function reactToComment(id: string, emoji: string) {
  const result = await internationalCall<{ active: boolean }>("/v1/reactions", {
    kind: "comment", target: commentNumber(id), emoji,
  });
  return result.active;
}
