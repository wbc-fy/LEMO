import type { Row } from "../core";
import type { AdminCommentRow, AdminPostRow, Paged } from "./types";
import type { PostStatus } from "../../types";
import { fmtPB, requireRemote } from "./shared";
import { pb } from "../../pocketbase";
import { q, rk } from "../core";

/* ---------- 内容巡查面板 ---------- */

/** PB 行 → AdminPostRow（不过 postSchema：后台要看原始值，含缺列/脏值） */
function toAdminPostRow(r: Row): AdminPostRow {
  return {
    id: String(r.id ?? ""),
    legacyId: typeof r.legacyId === "string" ? r.legacyId : "",
    title: typeof r.title === "string" ? r.title : "(无标题)",
    authorName: typeof r.authorName === "string" ? r.authorName : "",
    board: typeof r.board === "string" ? r.board : "",
    created: typeof r.created === "string" ? r.created : undefined,
    updated: typeof r.updated === "string" ? r.updated : undefined,
    reviewText: [r.excerpt, r.tags, r.siteTags].filter(Boolean).join("\n"),
    reviewPhotos: Array.isArray(r.photo) ? r.photo.filter((file): file is string => typeof file === "string") : [],
    pinned: r.pinned === true, // 批次11：置顶/加精现值（bool 列缺省 false）
    essence: r.essence === true,
    status: typeof r.status === "string" && r.status ? (r.status as PostStatus) : "published",
    removedAt: typeof r.removedAt === "string" && r.removedAt ? r.removedAt : undefined,
    modNote: typeof r.modNote === "string" && r.modNote ? r.modNote : undefined,
  };
}

/**
 * 帖子真分页（-created 新在前）；**只取 published**——巡查面板管的是线上内容，
 * 回收站/待审走 listPostsByStatusPaged。迁移 1793132800 之前这里无过滤（当时只有
 * 一种状态），加状态机后不加过滤就会把草稿和回收站帖混进巡查列表。
 */
export async function listPostsPaged(page: number, perPage = 20): Promise<Paged<AdminPostRow>> {
  await requireRemote();
  const res = await pb().collection("posts").getList<Row>(page, perPage, {
    filter: "status='published'",
    sort: "-created",
    requestKey: rk(),
  });
  return {
    items: res.items.map(toAdminPostRow),
    totalItems: res.totalItems,
    page: res.page,
    totalPages: res.totalPages,
  };
}

/**
 * 按状态取帖子真分页（后台「稿件处置」面板）：
 * - `removed` 回收站，按 removedAt **升序** = 最早到期的排最前（30 天倒计时紧的先看）
 * - `pending` 待审，按 updated **升序** = 先提交先审
 */
export async function listPostsByStatusPaged(
  status: "removed" | "pending",
  page: number,
  perPage = 20
): Promise<Paged<AdminPostRow>> {
  await requireRemote();
  const res = await pb().collection("posts").getList<Row>(page, perPage, {
    filter: `status=${q(status)}`,
    sort: status === "removed" ? "removedAt" : "updated",
    requestKey: rk(),
  });
  return {
    items: res.items.map(toAdminPostRow),
    totalItems: res.totalItems,
    page: res.page,
    totalPages: res.totalPages,
  };
}

/** 评论真分页（-created 新在前）；带父帖 legacyId 供跳转现场 */
export async function listCommentsPaged(page: number, perPage = 20): Promise<Paged<AdminCommentRow>> {
  await requireRemote();
  const res = await pb().collection("comments").getList<Row>(page, perPage, { sort: "-created", requestKey: rk() });
  return {
    items: res.items.map((r) => ({
      id: String(r.id ?? ""),
      legacyId: typeof r.legacyId === "string" ? r.legacyId : "",
      postId: typeof r.postId === "string" ? r.postId : "",
      text: typeof r.text === "string" ? r.text : "",
      authorName: typeof r.authorName === "string" ? r.authorName : "",
      created: typeof r.created === "string" ? r.created : undefined,
    })),
    totalItems: res.totalItems,
    page: res.page,
    totalPages: res.totalPages,
  };
}

/** 管理员处置动作（迁移 1793132800 状态机的四个入口；彻底删除不在此列，它是 DELETE 不是转移） */
export type PostAction = "return" | "remove" | "restore" | "approve";

/**
 * 处置帖子 = 状态机唯一写入口。
 * - `return`  → draft    退回作者草稿箱（原因必填）
 * - `remove`  → removed  移入回收站，记 removedAt 起算 30 天（原因必填）
 * - `restore` → published 回收站恢复（清 removedAt；原因留档不抹，是审计痕）
 * - `approve` → published 放行待审稿件
 * **原因必填闸门写在这里而不是各面板里**：四个动作分散校验迟早漏一个，而漏掉原因的
 * 退回等于告诉作者「你违规了」却不说哪儿违规。
 * 通知作者由服务端 lifecycle.pb.js 在状态转移成功后发（前端不参与 → 漏发不了）；
 * 越权面由 moderation.pb.js R6 兜底（非管理员改 status 一律还原原值）。
 * 走 update 而非 delete → deleteRule 完全不用动，且回收站里的帖子评论/点赞原样保留。
 */
export async function moderatePost(rowId: string, action: PostAction, note?: string): Promise<void> {
  await requireRemote();
  const reason = (note ?? "").trim();
  if ((action === "return" || action === "remove") && !reason) {
    throw new Error("请填写处置原因（作者会在通知和草稿箱里看到它）");
  }
  const body: Row =
    action === "return"
      ? { status: "draft", modNote: reason }
      : action === "remove"
        ? { status: "removed", removedAt: fmtPB(new Date()), modNote: reason }
        : action === "restore"
          ? { status: "published", removedAt: null } // null 清 DateField（savePost 清 photo 同款）
          : { status: "published" };
  await pb().collection("posts").update(rowId, body, { requestKey: rk() });
}

/**
 * 彻底删除（回收站里的不可逆动作）：真 DELETE，与 30 天到期 cron 做的是同一件事。
 * 不做评论级联——与作者自删同语义（deleteAnyPost 旧注释的既有裁决），孤行评论因父帖
 * 详情页 404 而不可达，不额外引入级联复杂度。
 */
export async function purgePost(rowId: string): Promise<void> {
  await requireRemote();
  await pb().collection("posts").delete(rowId, { requestKey: rk() });
}

/** 可切换的帖子运营标记（批次11：置顶 / 加精） */
export type PostFlag = "pinned" | "essence";

/**
 * 置顶/取消置顶、加精/取消加精（批次11；posts updateRule 的 ADMIN 分支，迁移 1792873600）。
 * moderation 特权回滚对 admin 放行（e.auth.getBool("isAdmin") 实时读 DB，撤权即时失效）。
 * 失败抛错（面板乐观更新回滚 + toast）；400(create)/404(update·delete) 一并当拒绝处理
 * （红线10 教义，调用方 isNotFound 判定「内容已不存在」）。
 */
export async function setPostFlag(rowId: string, flag: PostFlag, value: boolean): Promise<void> {
  await requireRemote();
  await pb().collection("posts").update(rowId, { [flag]: value }, { requestKey: rk() });
}

/** 删任意评论（deleteRule ADMIN 分支，P13b 实证） */
export async function deleteAnyComment(rowId: string): Promise<void> {
  await requireRemote();
  await pb().collection("comments").delete(rowId, { requestKey: rk() });
}
