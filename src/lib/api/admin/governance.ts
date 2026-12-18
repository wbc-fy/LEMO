import type { DesignerShop, MessageContext, PrivateMessage, ReportRecord, ReportStatus } from "../../types";
import { reportReasonLabel } from "../../config";
import { utcDayStart, waitingSince } from "./home";
import { requireRemote } from "./shared";
import { listRows, q, rk, rowByLegacyId } from "../core";
import { parseRows, reportSchema, shopSchema } from "../../schemas";
import { pb } from "../../pocketbase";
import { withReportContextLinks } from "../reports";
import { moderatePost } from "./moderation";

/* ---------- 举报处理面板 ---------- */

/**
 * 全量举报（管理员）：-created 新在前；可选按处置状态筛选。
 * listRule 的 isAdmin 分支放行全量（探针 P5 实证 A 读到非本人举报）。
 * 远程/查询失败抛错（面板要看到真错误，不静默空列表）。
 */
export async function reportQueue(options: {
  status?: ReportStatus;
  kind?: ReportRecord["targetKind"];
  reason?: ReportRecord["reason"];
  overdue?: boolean;
  today?: boolean;
  oldest: boolean;
  page: number;
}) {
  await requireRemote();
  const { status, kind, reason, oldest, page } = options;
  const filter = [
    status && "status=" + q(status),
    kind && "targetKind=" + q(kind),
    reason && "reason=" + q(reason),
    options.overdue && status === "pending" && "created<=" + q(waitingSince()),
    options.today && status === "resolved" && "resolvedAt>=" + q(utcDayStart()),
  ].filter(Boolean).join(" && ");
  const result = await pb().collection("reports").getList(page, 25, {
    filter, sort: oldest ? "created,id" : "-created,-id", requestKey: rk(),
  });
  const rows = parseRows(reportSchema, result.items);
  if (rows.length !== result.items.length) throw new Error("举报数据不完整，请检查服务端记录");
  return {
    items: await withReportContextLinks(rows),
    total: result.totalItems,
    pages: Math.max(1, result.totalPages),
  };
}

export async function listAllReports(status?: ReportStatus): Promise<ReportRecord[]> {
  await requireRemote();
  const filter = status ? `status=${q(status)}` : "";
  const rows = await listRows("reports", filter, "-created");
  return withReportContextLinks(parseRows(reportSchema, rows));
}

/** 流转举报处置状态（pending → resolved/rejected）；update 规则 = ADMIN（P7a 实证）。
 *  B6：notes.handleNote 进内部审计表（钩子落痕），notes.resultNote 是举报者可见结论；
 *  冲突（已被另一管理员处理）钩子 400，调用侧 toast 文案+重拉。 */
export async function setReportStatus(
  id: string,
  status: ReportStatus,
  notes?: { handleNote?: string; resultNote?: string }
): Promise<void> {
  await requireRemote();
  await pb().collection("reports").update(
    id,
    { status, handleNote: notes?.handleNote ?? "", resultNote: notes?.resultNote ?? "" },
    { requestKey: rk() }
  );
}

/** B6 内部审计痕（仅管理员可读：report_audit 规则 isAdmin）：filed + 处置行 */
export interface ReportAuditRow {
  id: string;
  reportId: string;
  handlerId: string;
  handleNote: string;
  beforeState: string;
  afterState: string;
  action: string;
  created?: string;
}

export async function listReportAudit(reportId: string): Promise<ReportAuditRow[]> {
  await requireRemote();
  const rows = await listRows("report_audit", `reportId=${q(reportId)}`, "created");
  return rows.map((r) => ({
    id: String(r.id ?? ""),
    reportId: String(r.reportId ?? ""),
    handlerId: String(r.handlerId ?? ""),
    handleNote: String(r.handleNote ?? ""),
    beforeState: String(r.beforeState ?? ""),
    afterState: String(r.afterState ?? ""),
    action: String(r.action ?? ""),
    created: typeof r.created === "string" ? r.created : undefined,
  }));
}

/** B6 店铺外链治理：全量列表 + 失效停用/恢复（update 规则 isAdmin||本人） */
export async function listAllShops(): Promise<DesignerShop[]> {
  await requireRemote();
  return parseRows(shopSchema, await listRows("shops", "", "created"));
}

export async function setShopStatus(id: string, status: "active" | "disabled"): Promise<void> {
  await requireRemote();
  await pb().collection("shops").update(id, { status }, { requestKey: rk() });
}

/**
 * R-14：核准店铺外链（运营把店主改过的 url 复核通过）。
 * needsReview 只由服务端钩子写：**url 未变的更新不会改复核位**，所以这里显式置 false
 * 是唯一放行通道（店主自己 PATCH false 会被 shopsguard 还原）。
 */
export async function approveShopReview(id: string): Promise<void> {
  await requireRemote();
  await pb().collection("shops").update(id, { needsReview: false }, { requestKey: rk() });
}

export interface PendingBuyLink {
  id: string;
  title: string;
  buyUrl: string;
  authorId: string;
}

/** 作品「单挂商品链接」待复核清单（迁移 1800012000，R-14 同口径）。
 *  管理员 listRule 放行全量；只读标题/链接，核准通道与店铺同款（唯一能清复核位的路径）。 */
export async function listPendingBuyLinks(): Promise<PendingBuyLink[]> {
  await requireRemote();
  const rows = await listRows("mod_parts", "buyNeedsReview = true", "-created");
  return rows
    .map((row) => ({
      id: String(row.id ?? ""),
      title: String(row.title ?? ""),
      buyUrl: String(row.buyUrl ?? ""),
      authorId: String(row.authorId ?? ""),
    }))
    .filter((row) => row.id);
}

/** 核准作品商品链接：店主自己 PATCH false 会被服务端钩子还原，这里是唯一放行口。 */
export async function approveBuyLink(id: string): Promise<void> {
  await requireRemote();
  await pb().collection("mod_parts").update(id, { buyNeedsReview: false }, { requestKey: rk() });
}

/** B6 组织认领核验（M3 人工认领）：申请列表 + 批准/驳回（联动 orgs 由钩子做） */
export interface OrgClaimRow {
  id: string;
  orgId: string;
  userId: string;
  note: string;
  status: "pending" | "approved" | "rejected";
  handleNote: string;
  created?: string;
}

export async function listOrgClaims(status?: "pending" | "approved" | "rejected"): Promise<OrgClaimRow[]> {
  await requireRemote();
  const rows = await listRows("org_claims", status ? `status=${q(status)}` : "", "-created");
  return rows.map((r) => ({
    id: String(r.id ?? ""),
    orgId: String(r.orgId ?? ""),
    userId: String(r.userId ?? ""),
    note: String(r.note ?? ""),
    status: (r.status as OrgClaimRow["status"]) ?? "pending",
    handleNote: String(r.handleNote ?? ""),
    created: typeof r.created === "string" ? r.created : undefined,
  }));
}

export async function setOrgClaimStatus(id: string, status: "approved" | "rejected", handleNote?: string): Promise<void> {
  await requireRemote();
  await pb().collection("org_claims").update(id, { status, handleNote: handleNote ?? "" }, { requestKey: rk() });
}

/**
 * 删除举报目标内容并返回结果（「删除内容并处置」按钮）：
 *   targetId 存前端稳定 id（legacyId）→ rowByLegacyId 定位真实行 → 删除。
 * - "deleted"：目标存在并已删；
 * - "missing"：目标已不存在（作者自删/重复处置）→ UI 提示「内容已不存在，直接标记已处置」。
 * 删除 posts/comments 经放宽的 deleteRule（ADMIN 分支，P13 实证）。
 * 批次12 message 分支：私信 targetId=PB 行 id（无 legacyId 不走 rowByLegacyId），
 *   处置 = hide 路由**双端软删**（messages.pb.js ②：isAdmin/超管 → 两 hidden 位全置，
 *   留审计痕可逆，超管可在 /_/ 还原位）；路由 404（消息不存在）→ "missing"。
 */
export async function deleteReportTarget(report: ReportRecord): Promise<"deleted" | "missing"> {
  await requireRemote();
  // 执行动作前复核队列快照，防止过期页面直接处置已结案的目标。
  const current = await pb().collection("reports").getOne(report.id, {
    fields: "status,targetId,targetKind", requestKey: rk(),
  });
  if (current.status !== "pending" || current.targetId !== report.targetId || current.targetKind !== report.targetKind)
    throw new Error("这条举报已被处理或目标已变化，请刷新查看");
  if (report.targetKind === "message") {
    try {
      await pb().send("/api/lemo/messages/hide", {
        method: "POST",
        body: { messageId: report.targetId },
        requestKey: rk(),
      });
      return "deleted";
    } catch (err) {
      // 400/404 一并当拒绝教义（批次7）；404 = 消息已不存在 → missing
      if ((err as { status?: number })?.status === 404) return "missing";
      throw err;
    }
  }
  const isComment = report.targetKind === "comment";
  const coll = isComment ? "comments" : "posts";
  const row = await rowByLegacyId(coll, report.targetId);
  if (!row) return "missing";
  if (isComment) {
    await pb().collection("comments").delete(row.id, { requestKey: rk() });
  } else {
    // 帖子改走软删进回收站（迁移 1793132800）：举报处置误判可在 30 天内恢复，
    // 作者可见处置原因。举报人填写的补充说明可能包含隐私，仅供审核。
    await moderatePost(
      row.id,
      "remove",
      "举报处置：" + reportReasonLabel(report.reason)
    );
  }
  return "deleted";
}

/* ---------- 私信举报上下文（批次12，MessageContextSheet 消费） ---------- */

/**
 * 拉取被举报私信的会话上下文（目标 ±5 条）。服务端三重闸门（messages.pb.js ③）：
 * 管理员准入 + **必须存在关联举报行**（审计闸门，防凭权窥私）+ 最小字段暴露。
 * 返回 null = 无权/无关联举报/消息不存在/网络失败（400/404 一并当拒绝教义，
 * UI 显示「无法查看上下文」而非报错——与 checkAdmin 的"离线抛错"相反，本函数
 * 失败无重试意义：闸门拒绝是确定性语义）。
 */
export async function getMessageContext(messageId: string): Promise<MessageContext | null> {
  await requireRemote();
  if (!messageId) return null;
  try {
    const res = await pb().send<Record<string, unknown>>(
      "/api/lemo/admin/message-context?messageId=" + encodeURIComponent(messageId),
      { method: "GET", requestKey: rk() }
    );
    if (!res || res.ok !== true) return null;
    // 手工窄化（路由回最小字段形状，不经 zod——形状由 messages.pb.js ③ 服务端保证）
    const toMsg = (m: unknown): PrivateMessage | null => {
      const r = m as Record<string, unknown> | null;
      if (!r || typeof r.id !== "string" || typeof r.senderId !== "string") return null;
      return {
        id: r.id,
        senderId: r.senderId,
        recipientId: typeof r.recipientId === "string" ? r.recipientId : "",
        text: typeof r.text === "string" ? r.text : "",
        read: Boolean(r.read),
        created: typeof r.created === "string" ? r.created : "",
      };
    };
    const target = toMsg(res.target);
    if (!target) return null;
    const rawCtx = Array.isArray(res.context) ? res.context : [];
    const context = rawCtx.map(toMsg).filter((m): m is PrivateMessage => m !== null);
    const u = (res.users ?? {}) as Record<string, unknown>;
    const minU = (x: unknown) => {
      const r = x as Record<string, unknown> | null;
      return r && typeof r.id === "string"
        ? { id: r.id, handle: String(r.handle ?? ""), name: String(r.name ?? "") }
        : null;
    };
    const rep = (res.report ?? {}) as Record<string, unknown>;
    return {
      target,
      context: context.length ? context : [target],
      users: { sender: minU(u.sender), recipient: minU(u.recipient) },
      report: {
        id: String(rep.id ?? ""),
        reason: String(rep.reason ?? ""),
        detail: String(rep.detail ?? ""),
        reporterId: String(rep.reporterId ?? ""),
        status: String(rep.status ?? ""),
        created: typeof rep.created === "string" ? rep.created : undefined,
      },
    };
  } catch {
    return null; // 401/403/404/网络失败：一律 null（UI「无法查看上下文」）
  }
}
