/**
 * 帖子域（数据访问层拆分模块 5/8）—— 论坛 / 广场 / 个人主页帖子查询 / 本地发布。
 * 模式详见 ./index.ts 总纲；本域特有：论坛流不输出广告帖（规范 §08.2），
 * 广场流才含广告位；本地发布走"置顶插入 + 写穿"保证演示闭环。
 */
import { storageKeys } from "../config";
import { findPostById, mockAdSlots, mockPosts } from "../mock";
import { pb } from "../pocketbase";
import { parseRow, parseRows, postSchema } from "../schemas";
import type { AdSlot, Post } from "../types";
import { storageGet, storageSet } from "../utils";
import {
  listRows,
  mergeById,
  mockReturn,
  q,
  remoteBoot,
  result,
  rowByLegacyId,
  serializePost,
  withId,
} from "./core";

/* ---------- 论坛 / 广场 ---------- */

/** 获取帖子列表；可按板块过滤（"全部"或空表示不过滤）。远程用户帖 + mock 内容帖合并 */
export async function getPosts(board?: string): Promise<Post[]> {
  const remote = await remoteBoot();
  let userPosts: Post[] = [];
  if (remote) {
    try {
      const filter = board && board !== "全部" ? `board=${q(board)}` : "";
      const rows = await listRows("posts", filter, "-created");
      userPosts = parseRows(postSchema, rows.map(withId)).filter((p) => !p.isAd);
    } catch { userPosts = []; }
  }
  const list =
    board && board !== "全部" ? mockPosts.filter((p) => p.board === board) : mockPosts;
  // 论坛流不输出广告帖（规范 §08.2：论坛不插商业广告；广告只属于广场）
  return result(mergeById(userPosts, list.filter((p) => !p.isAd)), remote);
}

/** 广场推荐流：精选帖 + 广告位（内容与广告暂留 mock，Phase 2 迁 CMS） */
export async function getPlazaFeed(): Promise<{ posts: Post[]; ads: AdSlot[] }> {
  const featured = mockPosts.filter((p) => p.featured);
  return mockReturn({ posts: featured, ads: mockAdSlots });
}

export async function getPostById(id: string): Promise<Post | undefined> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const row = await rowByLegacyId("posts", id);
      if (row) {
        const parsed = parseRow(postSchema, withId(row));
        if (parsed) return parsed;
      }
    } catch { /* 回落 mock */ }
  }
  return mockReturn(findPostById(id));
}

/** 按作者查帖子（官方主页展示其发布内容；广告帖保留标识） */
export async function getPostsByAuthor(authorId: string): Promise<Post[]> {
  const remote = await remoteBoot();
  let mine: Post[] = [];
  if (remote) {
    try {
      const rows = await listRows("posts", `authorId=${q(authorId)}`, "-created");
      mine = parseRows(postSchema, rows.map(withId));
    } catch { mine = []; }
  }
  return result(mergeById(mine, mockPosts.filter((p) => p.authorId === authorId)), remote);
}

/* ---------- 帖子查询（我的收藏 / 我的喜欢 / 个人主页） ---------- */

/** 按 ID 批量取帖子（保持传入顺序；远程用户帖优先，其余回落 mock；查不到静默跳过） */
export async function getPostsByIds(ids: string[]): Promise<Post[]> {
  const safeIds = ids ?? [];
  const remote = await remoteBoot();
  const found = new Map<string, Post>();
  if (remote && safeIds.length) {
    try {
      const filter = `(${safeIds.map((id) => `legacyId=${q(id)}`).join(" || ")})`;
      const rows = await listRows("posts", filter);
      for (const p of parseRows(postSchema, rows.map(withId))) found.set(p.id, p);
    } catch { /* 回落 mock */ }
  }
  const byId = new Map(mockPosts.map((p) => [p.id, p]));
  const out = safeIds
    .map((id) => found.get(id) ?? byId.get(id))
    .filter((p): p is Post => Boolean(p));
  return result(out, remote);
}

/**
 * 某用户主页公开的"喜欢"列表。
 * mock 实现：按用户 ID 确定性挑选一批他人帖子模拟其公开喜欢记录，
 * Phase 2 替换为账号维度接口。
 */
export async function getPublicLikes(userId: string): Promise<Post[]> {
  const seed = (userId ?? "").length;
  const liked = mockPosts
    .filter((p, i) => !p.isAd && p.authorId !== userId && (i + seed) % 3 !== 0)
    .slice(0, 8);
  return mockReturn(liked);
}

/* ---------- 本地发布（发布 → 本地立即可见 + 写穿服务器 → 首页合并展示） ---------- */

/** 读取本机发布的帖子副本（仅客户端有值；SSR 返回空数组） */
export function getLocalPosts(): Post[] {
  return storageGet<Post[]>(storageKeys.localPosts, []);
}

/**
 * 保存一条发布的帖子：本地置顶插入（立即可见），同时写穿服务器
 * （legacyId=客户端 id，两端同 id，首页合并时按 id 去重）。
 */
export function addLocalPost(post: Post): boolean {
  if (!post?.id) return false;
  const all = getLocalPosts();
  const ok = storageSet(storageKeys.localPosts, [post, ...all]);
  void (async () => {
    if (!(await remoteBoot())) return;
    try {
      if (!(await rowByLegacyId("posts", post.id))) {
        await pb().collection("posts").create(serializePost(post));
      }
    } catch { /* 弱网静默：本地副本仍保证演示闭环 */ }
  })();
  return ok;
}
