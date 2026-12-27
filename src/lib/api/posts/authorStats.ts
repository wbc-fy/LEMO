import { apiConfig } from "../../config";
import { findUserById } from "../../mock/users";
import { pb } from "../../pocketbase";
import type { Post } from "../../types";
import { demoLocal, overlayAuthors, q, remoteBoot, rk, type Row } from "../core";
import { parsePostRows } from "./photos";
import { getPostsByAuthor as demoPosts, getPublicLikes as demoLikes } from "./queries";

export type AuthorList = "notes" | "likes";
export type AuthorPage = { items: Post[]; page: number; total: number };
export type AuthorSummary = { total: number; likes: number; highlight: string };
const PAGE_SIZE = 24;

function isSample(author: string) {
  return apiConfig.backend === "mock" || (demoLocal() && !!findUserById(author));
}

export async function getAuthorSummary(author: string): Promise<AuthorSummary> {
  if (isSample(author)) {
    const notes = await demoPosts(author);
    return {
      total: notes.length,
      likes: notes.reduce((sum, post) => sum + (post.likes ?? 0), 0),
      highlight: notes.filter(eligible).sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))[0]?.id ?? "",
    };
  }
  if (!(await remoteBoot())) throw new Error("笔记统计暂不可用");
  return pb().send<AuthorSummary>("/api/lemo/author-posts", {
    method: "GET", query: { author }, cache: "no-store", requestKey: rk(),
  });
}

function eligible(post: Post) {
  return !post.isAd && post.covers?.[0]?.url && !post.covers[0].noteArt;
}

// 二次读取沿用 PB 可见性和图片派生。统计快照之后下架的内容不能复活。
async function readPosts(ids: string[], author?: string): Promise<Post[]> {
  if (!ids.length) return [];
  const filter = [
    "status='published'",
    ...(author ? ["authorId=" + q(author)] : []),
    "(" + ids.map((id) => "id=" + q(id)).join(" || ") + ")",
  ].join(" && ");
  const result = await pb().collection("posts").getList<Row>(1, PAGE_SIZE, {
    filter, skipTotal: true, requestKey: rk(),
  });
  const rows = new Map(result.items.map((row) => [row.id, row]));
  return overlayAuthors(parsePostRows(ids.map((id) => rows.get(id)).filter((row): row is Row => !!row)));
}

export async function getAuthorHighlight(author: string, id: string, notes: Post[]): Promise<Post | undefined> {
  if (!id) return;
  if (isSample(author)) return notes.find((note) => note.id === id && eligible(note));
  const [post] = await readPosts([id], author);
  return post && eligible(post) ? post : undefined;
}

export async function getAuthorPage(author: string, kind: AuthorList, page = 1): Promise<AuthorPage> {
  if (isSample(author)) {
    const all = await (kind === "notes" ? demoPosts(author) : demoLikes(author));
    return { items: all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: all.length, page };
  }
  if (!(await remoteBoot())) throw new Error("笔记列表暂不可用");
  if (kind === "likes") {
    const { ids, total } = await pb().send<{ ids: string[]; total: number }>("/api/lemo/author-posts", {
      method: "GET", query: { author, kind, page }, cache: "no-store", requestKey: rk(),
    });
    return { items: await readPosts(ids), total, page };
  }
  const result = await pb().collection("posts").getList<Row>(page, PAGE_SIZE, {
    filter: "status='published' && authorId=" + q(author),
    sort: "-created,id", requestKey: rk(),
  });
  return { items: await overlayAuthors(parsePostRows(result.items)), total: result.totalItems, page };
}

export function hasMorePosts(page: number, total: number) {
  return page * PAGE_SIZE < total;
}
