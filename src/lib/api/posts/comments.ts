import { sharedAccount } from "@/lib/api/core/site-routing";
import { watchSite } from "@/lib/api/core/site-refresh";
import { publicationTransport } from "../../edition/session";
import { listPage } from "../core/records";
import { domesticEdition, internationalEdition, isPublicationId } from "../../config";
import { requirePhone } from "@/lib/phoneGate";
import type { CoverStyle, PostComment } from "../../types";
import {
  currentOwnerId,
  demoLocal,
  isIntentionalMock,
  listRows,
  mockReturn,
  overlayAuthors,
  q,
  remoteBoot,
  rk,
  rowByLegacyId,
  serializeComment,
  withId,
} from "../core";
import { pb, sessionHandle, sessionUserId } from "../../pocketbase";
import type { Row } from "../core";
import { commentSchema, parseRow } from "../../schemas";
import { findPostById } from "../../mock/posts";
import { uid } from "../../utils";

/* ---------- 评论 realtime（批次4） ---------- */

/** 目标类型（迁移 1797100000）：帖子评论是缺省 `post`；站内作品与模型分别为 `mod_part`、`kit`。
 *  存量行 targetType 为空串（迁移回填前写入的），帖子侧查询把空串一并算作 post。 */
export type CommentTarget = "post" | "mod_part" | "kit" | "owned";

function targetFilter(targetId: string, target: CommentTarget): string {
  const id = `postId=${q(targetId)}`;
  return target === "post"
    ? `${id} && (targetType='' || targetType='post')`
    : `${id} && targetType=${q(target)}`;
}

/**
 * 订阅某帖新评论（CommentSection 挂载期订阅，返回解除函数供卸载调用）。
 * comments list 规则公开 → 匿名也可订阅；仅远程模式有意义，mock 模式返回 noop。
 * 广播行经 commentSchema 校验 + withId（legacyId → id），坏行丢弃。
 * 去重在 UI 侧按 id：本人评论已本地 append，广播回来跳过。
 */
export async function subscribeComments(
  postId: string,
  onNew: (c: PostComment) => void,
  onDelete?: (rowId: string) => void,
  target: CommentTarget = "post",
  loadedRows?: () => readonly string[],
): Promise<() => void> {
  const noop = () => {};
  if (!postId || (internationalEdition && isPublicationId(postId, target)) || !(await remoteBoot())) return noop;
  if (sharedAccount) {
    let previous: Set<string> | undefined;
    return watchSite(async current => {
      const loaded = loadedRows?.() ?? [];
      const page = await listPage("comments", 1, 200, {
        filter: targetFilter(postId, target), sort: "-created,-id", cache: "no-store",
      });
      if (!current()) return;
      const ids = new Set(page.items.map(row => String(row.id)));
      // 长帖只增量核对移出最新一页的行号，不重复下载历史正文。
      if (previous) {
        const missing = [...new Set([...previous, ...loaded])].filter(id => !ids.has(id));
        if (page.totalPages > 1) {
          for (let start = 0; start < missing.length; start += 40) {
            const batch = missing.slice(start, start + 40);
            const stillVisible = await listPage("comments", 1, batch.length, {
              filter: "(" + targetFilter(postId, target) + ") && (" + batch.map(id => "id=" + q(id)).join(" || ") + ")",
              fields: "id", cache: "no-store",
            });
            if (!current()) return;
            for (const row of stillVisible.items) ids.add(String(row.id));
          }
        }
        for (const id of missing) if (!ids.has(id)) onDelete?.(id);
        for (const row of page.items.slice().reverse()) {
          const rowId = String(row.id);
          if (previous.has(rowId)) continue;
          const item = parseRow(commentSchema, withId(row));
          if (item && item.postId === postId && (row.targetType || "post") === target) onNew({ ...item, rowId });
        }
      }
      previous = loadedRows ? new Set(page.items.map(row => String(row.id))) : ids;
    });
  }
  try {
    return await pb()
      .collection("comments")
      .subscribe(
        "*",
        (e) => {
          // 批次9：delete 广播实证带全量 record（含行 id，探针 2026-10-20）；
          // 级联删子行时每个子行各自广播 → UI 按 rowId 逐行移除
          if (e.action === "delete") {
            const rowId = (e.record as { id?: string } | undefined)?.id ?? "";
            if (onDelete && rowId) onDelete(rowId);
            return;
          }
          if (e.action !== "create") return;
          const raw = e.record as unknown as Row;
          const parsed = parseRow(commentSchema, withId(raw));
          const rowTarget = typeof raw.targetType === "string" && raw.targetType ? raw.targetType : "post";
          if (parsed && parsed.postId === postId && rowTarget === target) {
            onNew({ ...parsed, rowId: typeof raw.id === "string" ? raw.id : "" });
          }
        },
        { filter: targetFilter(postId, target), requestKey: rk() }
      );
  } catch {
    return noop; // 订阅失败：页面仍显示已拉取的评论，只是无实时更新
  }
}

/* ---------- 评论（批次3：独立 comments 集合，详情页评论解禁） ---------- */
/* 为什么独立集合而非内嵌 posts.comments JSON：内嵌无法单条增删改、无法做作者级
   权限隔离、写入要整帖 PATCH（并发覆盖）。独立集合每条评论一行，按 postId 查、
   按 authorId 隔离改删（服务端规则 authorId=@request.auth.id）。 */

/** 每页按创建顺序读取，区分服务失败和成功的空列表。 */
export type CommentsPage = {
  items: PostComment[];
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
};

/** R-10：帖子和改件评论均有界分页，帖子保留原先的首批 200 条。 */
export async function getCommentsPage(
  postId: string,
  target: CommentTarget = "mod_part",
  page = 1,
  perPage = 30,
): Promise<CommentsPage> {
  if (internationalEdition && isPublicationId(postId, target)) {
    const transport = publicationTransport();
    if (!transport?.discussion) throw Error("此功能目前还不被支持");
    const { publicationComments } = await import("../../edition/publication-discussion");
    return publicationComments(transport, postId, page, Math.min(50, perPage));
  }
  const remote = await remoteBoot();
  if (!remote && target === "post" && isIntentionalMock()) {
    const items = findPostById(postId)?.comments ?? [];
    return mockReturn({ items, page: 1, perPage, totalItems: items.length, totalPages: 1 });
  }
  if (!remote) throw new Error("暂时无法连接评论服务");
  const safePage = Math.max(1, Math.floor(page));
  const safePerPage = Math.min(target === "post" ? 200 : 50, Math.max(1, Math.floor(perPage)));
  const filter = targetFilter(postId, target);
  // 国际版先取最新讨论，再接原有楼层。跨库边界可能落在页内，按旧库偏移补齐，
  // 避免两库分别读第 n 页后直接截断，导致旧评论永久漏读。
  const network = internationalEdition && sessionUserId()
    ? await (await import("@/lib/edition/discussion")).discussionPage(target, postId, safePage, safePerPage)
    : undefined;
  const skip = Math.max(0, (safePage - 1) * safePerPage - (network?.totalItems ?? 0));
  const oldPage = Math.floor(skip / safePerPage) + 1;
  const offset = skip % safePerPage;
  const need = safePerPage - (network?.items.length ?? 0);
  const read = (n: number) => listPage("comments", n, safePerPage, { filter, sort: "created,id" });
  const res = need ? await read(oldPage) : await listPage("comments", 1, 1, { filter, fields: "id" });
  const rows = res.items.slice(offset, offset + need);
  if (offset && rows.length < need && oldPage < res.totalPages) {
    rows.push(...(await read(oldPage + 1)).items.slice(0, need - rows.length));
  }
  const out: PostComment[] = [];
  for (const r of rows) {
    const parsed = parseRow(commentSchema, withId(r));
    if (parsed) out.push({ ...parsed, rowId: typeof r.id === "string" ? r.id : "" });
  }
  const items = await overlayAuthors(out);
  if (!network) return { items, page: res.page, perPage: res.perPage, totalItems: res.totalItems, totalPages: res.totalPages };
  const totalItems = res.totalItems + network.totalItems;
  return { items: [...network.items, ...items], page: safePage, perPage: safePerPage, totalItems,
    totalPages: Math.ceil(totalItems / safePerPage) };
}

export async function getComments(postId: string, target: CommentTarget = "post"): Promise<PostComment[]> {
  if (internationalEdition) {
    const first = await getCommentsPage(postId, target, 1, 200);
    if (target === "post") return first.items;
    const all = new Map(first.items.map(item => [item.id, item]));
    for (let page = 2; page <= first.totalPages; page++) {
      const next = await getCommentsPage(postId, target, page, first.perPage);
      for (const item of next.items) all.set(item.id, item);
    }
    return [...all.values()];
  }
  const remote = await remoteBoot();
  if (!remote) {
    if (target !== "post") throw new Error("暂时无法连接评论服务");
    return mockReturn(findPostById(postId)?.comments ?? []);
  }
  try {
    const filter = targetFilter(postId, target);
    const rows = target !== "post"
      ? await pb().collection("comments").getFullList<Row>({ filter, sort: "created,id", requestKey: rk() })
      : await listRows("comments", filter, "created");
    // 批次9：rowId 影子字段（PB 行 id）从原始行取——withId 会把 id 覆盖成 legacyId，
    // 行 id 必须在覆盖前捕获（realtime delete 广播按行 id 移除）
    const out: PostComment[] = [];
    for (const r of rows) {
      const parsed = parseRow(commentSchema, withId(r));
      if (parsed) out.push({ ...parsed, rowId: typeof r.id === "string" ? r.id : "" });
    }
    // 批次10：读时作者覆盖——楼层区改名/换头像实时联动（realtime 新行是刚写的
    // 快照=现值，无需覆盖；下次整页加载自然刷新）
    return await overlayAuthors(out);
  } catch (error) {
    if (target !== "post") throw error;
    return demoLocal() ? (findPostById(postId)?.comments ?? []) : [];
  }
}

/**
 * 发表评论：写穿服务器（评论天然是服务端内容，离线不落本地）。authorId 由
 * serializeComment 盖当前会话身份；createRule 要求登录，未登录/离线会抛错由 UI 提示。
 * 返回含 authorId 的新评论（UI 据此判定本人可删）。
 */
export async function addComment(input: {
  postId: string;
  text: string;
  authorName: string;
  authorAvatar?: CoverStyle;
  /** 批次9：父楼层 legacyId（楼中楼；空/缺省 = 顶层楼层） */
  parentId?: string;
  /** 批次9：楼中楼内被回复者 handle（「回复 @x：」前缀） */
  replyToHandle?: string;
  /** 国际版的被回复者社区编号。旧评论没有这个字段。 */
  replyToSubject?: string;
  /** 评论目标类型（缺省 post；改件作品评论传 mod_part，迁移 1797100000） */
  target?: CommentTarget;
}): Promise<PostComment & { pendingReview?: boolean }> {
  if (domesticEdition) throw new Error("此功能目前还不被支持");
  if (internationalEdition && isPublicationId(input.postId, input.target)) {
    const transport = publicationTransport();
    if (!transport?.discussion) throw Error("此功能目前还不被支持");
    const { publicationReply } = await import("../../edition/publication-discussion");
    return publicationReply(transport, input.postId, input.text, input.parentId, input.replyToSubject);
  }
  const comment = {
    id: uid("cmt"),
    postId: input.postId,
    targetType: input.target ?? "post",
    authorName: input.authorName,
    authorAvatar: input.authorAvatar,
    text: input.text,
    time: new Date().toISOString(),
    parentId: input.parentId ?? "",
    replyToHandle: input.replyToHandle ?? "",
    // 作者 handle 快照：本地 append 立即可链（serializeComment 同款缺省会话 handle）
    authorHandle: sessionHandle() ?? "",
  };
  if (internationalEdition) {
    const authorId = currentOwnerId();
    const { sendReply } = await import("@/lib/edition/discussion");
    if (authorId !== currentOwnerId()) throw Error("账号已切换，请重新打开讨论");
    const id = await sendReply(comment.targetType, input.postId, input.text, comment.parentId, input.replyToSubject);
    return { ...comment, id, rowId: id, authorId, pendingReview: true };
  }
  if (!(await remoteBoot())) {
    throw new Error("离线模式无法发表评论，请检查网络后重试");
  }
  // 批次9：create 返回的行 id 塞 rowId——否则本人行在本设备 realtime delete 广播
  // 按 rowId 匹配不到（本人删除/级联仍走本地 id 路径，不受影响）
  await requirePhone();
  const row = await pb().collection("comments").create<{ id: string; reviewKey?: string }>(serializeComment(comment));
  return { ...comment, pendingReview: !!row?.reviewKey, authorId: currentOwnerId(), rowId: row?.id ?? "" };
}

/** 删除评论（仅作者本人；服务端按 authorId 隔离，非本人 404）。返回是否删除成功。 */
export async function deleteComment(commentId: string, postId?: string): Promise<boolean> {
  if (internationalEdition && (commentId.startsWith("pubc_") || isPublicationId(postId ?? ""))) {
    const transport = publicationTransport();
    if (!transport?.interactions || !postId) return false;
    try {
      const { removePublicationComment } = await import("../../edition/publication-interactions");
      await removePublicationComment(transport, postId, commentId);
      return true;
    } catch { return false; }
  }
  if (internationalEdition && commentId.startsWith("net_")) {
    try {
      const { withdrawComment } = await import("@/lib/edition/discussion");
      await withdrawComment(commentId);
      return true;
    } catch { return false; }
  }
  if (!(await remoteBoot())) return false;
  const existing = await rowByLegacyId("comments", commentId);
  if (!existing) return false;
  try {
    await pb().collection("comments").delete(existing.id);
    return true;
  } catch {
    return false; // 非作者/弱网：静默失败，UI 保留原评论
  }
}
