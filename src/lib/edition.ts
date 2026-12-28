import { domesticEdition } from "./config";
import type { Post } from "./types";

/** 旧论坛稿可作为草稿改投广场，已提交的内容只保留浏览和删除。 */
export function isArchivedForumPost(post: Pick<Post, "board" | "status">) {
  return domesticEdition && post.board !== "广场" && post.status !== "draft";
}
