/**
 * 运营后台域（数据访问层拆分模块，批次7 新增）—— /admin 中文可视化管理面板的全部读写。
 *
 * 架构（探针实证，见计划「★ 探针定型结论」）：PB 规则放宽 `@request.auth.isAdmin = true`
 *   + 客户端直连 SDK，**无服务端代理**。管理员 = 站内普通账号打 isAdmin 标记（超管凭据
 *   绝不进浏览器）。所有写操作由 PB 集合规则服务端兜底（非管理员 create→400、
 *   record 级 update/delete→404、list→200 空），本文件的调用方一律是已通过 checkAdmin
 *   的管理员 UI。
 *
 * ⚠️ 错误语义（与 C 端刻意相反）：C 端读容错回落空/mock（弱网不崩），**管理后台要看到
 *   真错误** → 除少数幂等/公开函数外一律「远程 only 抛错」（submitReport 同款范式），
 *   由面板 catch 后 toast 真实原因，绝不静默假成功。
 *
 * ⚠️ checkAdmin 设计（探针修正）：PB list 规则恒假时返回 **200-空**而非 403 → 不能靠
 *   「拉 sensitive_words 判 403」探管理员。改用**自读用户记录**：users viewRule="" 公开、
 *   isAdmin 非受保护字段（不像 email 受 emailVisibility）→ getOne(myId).isAdmin 即服务端
 *   权威判定（读实时 DB，撤权即时反映，P18 实证）。
 *
 * 防循环规则②：本文件只 import core + 六叶子（config/pocketbase/schemas/types）。
 * reports/sensitive_words/announcements 均无 legacyId（纯服务端实体）→ 直接用 PB 行 id；
 *   posts/comments 有 legacyId（前端 URL 用），巡查行同时带 id（删除用）与 legacyId（跳转用）。
 */
import { apiConfig, banDurations } from "../config";
import { pb, sessionUserId } from "../pocketbase";
import {
  announcementSchema,
  buildModelCmsSchema,
  kitSchema,
  modPartRowSchema,
  parseRow,
  parseRows,
  reportSchema,
  sensitiveWordSchema,
  shopSchema,
} from "../schemas";
import type {
  Announcement,
  BanDuration,
  BuildModelCms,
  DesignerShop,
  Kit,
  KitGrade,
  MessageContext,
  ModPartLicense,
  ModelPhoto,
  PostStatus,
  PrivateMessage,
  ReportRecord,
  ReportStatus,
  SensitiveWord,
  SensitiveWordCategory,
  User,
} from "../types";
import {
  applyPhotoEdit,
  derivePhotoList,
  derivePhotoUrl,
  isUniqueConflict,
  listRows,
  mapUserRow,
  q,
  remoteBoot,
  rk,
  rowByLegacyId,
  uploadPhoto,
} from "./core";
import type { PhotoEdit, Row } from "./core";
import { fetchSelfFlags, fetchUserFlags } from "./users";

/* ---------- 内部工具 ---------- */

/** 远程 only 前置：确保远程模式 + 已登录，返回当前用户 id；否则抛错（面板 toast 真因） */
async function requireRemote(): Promise<string> {
  if (!(await remoteBoot())) throw new Error("离线模式无法使用运营后台，请检查网络后重试");
  const uid = sessionUserId();
  if (!uid) throw new Error("请先登录后再使用运营后台");
  return uid;
}

/** PB 日期字面量（空格形 "YYYY-MM-DD HH:MM:SS"，探针 P15 实证 filter/DateField 均接受）；UTC */
function fmtPB(d: Date): string {
  return d.toISOString().slice(0, 19).replace("T", " ");
}
/** 图表日期标签 "MM-DD" */
function fmtMD(d: Date): string {
  return d.toISOString().slice(5, 10);
}
/** 今天 UTC 零点 + offsetDays（趋势分桶边界用；PB created 存 UTC，按 UTC 日界对齐） */
function utcMidnight(offsetDays: number): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d;
}
/** 永久封禁哨兵（远未来时刻；authRule `bannedUntil < @now` 永不为真 → 永久拦截） */
const FOREVER = "2099-12-31 23:59:59";

/* ---------- 导出类型 ---------- */

/** 概览统计（4 路 count-only，单路失败回落 0） */
export interface AdminStats {
  users: number;
  posts: number;
  comments: number;
  pendingReports: number;
}
/** 趋势图单点（day = "MM-DD" 标签，count = 当日新增帖数） */
export interface TrendPoint {
  day: string;
  count: number;
}
/** 真分页结果（巡查面板「加载更多」用；PB getList 原生分页） */
export interface Paged<T> {
  items: T[];
  totalItems: number;
  page: number;
  totalPages: number;
}
/** 巡查帖子行（轻量映射，不过 postSchema——管理面板只需标题/作者/时间/删除键） */
export interface AdminPostRow {
  id: string; // PB 行 id（处置/删除用）
  legacyId: string; // 前端稳定 id（跳转 /posts/{legacyId} 用）
  title: string;
  authorName: string;
  board: string;
  created?: string;
  /** autodate 更新时间；待审队列按它升序（先提交先审）并作为"提交于"展示 */
  updated?: string;
  /** 批次11：置顶/加精现值（巡查面板切换开关的展示依据；缺省 false 直读容错） */
  pinned?: boolean;
  essence?: boolean;
  /** 生命周期（迁移 1793132800）：回收站/待审面板的展示与倒计时依据 */
  status?: PostStatus;
  /** 移入回收站时刻（PB 日期字面量 "YYYY-MM-DD HH:MM:SS"，UTC） */
  removedAt?: string;
  /** 管理员处置原因（退回/移除时必填，作者通知与草稿箱都引用） */
  modNote?: string;
}
/** 巡查评论行（带父帖 legacyId 供跳转现场） */
export interface AdminCommentRow {
  id: string;
  legacyId: string;
  postId: string; // 父帖 legacyId
  text: string;
  authorName: string;
  created?: string;
}
/** 可切换的用户特权标记（verified 邮箱验证 / official 认证徽章 / isAdmin 管理员指认） */
export type UserFlag = "verified" | "official" | "isAdmin";

/* ---------- 准入探针 ---------- */

/**
 * 服务端权威管理员判定（AdminLoader 门控）。自读用户记录 isAdmin：
 *   users viewRule="" 公开 → getOne 恒可读；isAdmin 非受保护字段 → 直返 DB 实时值。
 * - 未登录 → false（UI 先于本函数用 sessionUserId 门控 LoginPrompt，此处兜底）；
 * - 离线 → 抛错（面板显示「网络错误 + 重试」，不误判为「非管理员」）；
 * - getOne 网络失败 → 抛错（同上，交 UI ErrorBox）。
 */
export async function checkAdmin(): Promise<boolean> {
  if (!(await remoteBoot())) throw new Error("离线模式无法验证管理员身份，请检查网络后重试");
  const uid = sessionUserId();
  if (!uid) return false;
  // hidden 迁移后自读 users 不再带 isAdmin → 走 self-flags 通道（服务端实时真值）
  const flags = await fetchSelfFlags();
  if (!flags) throw new Error("管理员身份验证失败（网络或通道异常），请重试");
  return flags.isAdmin;
}

/* ---------- 概览面板 ---------- */

/**
 * 全站统计：4 路 getList(1,1,{filter}) 并行，只取 totalItems（users.getUserStats 范式）。
 * users/posts/comments listRule 公开、reports 经 isAdmin 放行全量 → 管理员可直调。
 * 单路失败（规则/网络）独立回落 0，不拖垮整组。
 */
export async function getAdminStats(): Promise<AdminStats> {
  await requireRemote();
  const count = (collection: string, filter: string): Promise<number> =>
    pb()
      .collection(collection)
      .getList(1, 1, { filter, requestKey: rk() })
      .then((r) => r.totalItems)
      .catch(() => 0);
  const [users, posts, comments, pendingReports] = await Promise.all([
    count("users", ""),
    // 只数线上可见的（迁移 1793132800）：概览的"帖子"是站点内容量，管理员移除一帖
    // 就该看到它掉下来。getPostTrend 刻意**不加**此过滤——那图量的是"当日新增发帖行为"，
    // 加了会让历史柱子随后续处置回缩，读图的人会以为数据丢了
    count("posts", "status='published'"),
    count("comments", ""),
    count("reports", `status=${q("pending")}`),
  ]);
  return { users, posts, comments, pendingReports };
}

/**
 * 近 N 天新增帖子趋势（CSS 柱形图数据源）。N 路 count-only 并行，按 UTC 日界分桶：
 *   filter = `created>=当日起 && created<次日起`（空格形字面量，P15 实证）。
 * ⚠️ 全表扫（posts 无 created 索引）——十万行级前无碍，到量级加索引迁移（计划风险#6）。
 */
export async function getPostTrend(days = 14): Promise<TrendPoint[]> {
  await requireRemote();
  const buckets: { label: string; start: string; end: string }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const s = utcMidnight(-i);
    buckets.push({ label: fmtMD(s), start: fmtPB(s), end: fmtPB(utcMidnight(-i + 1)) });
  }
  const counts = await Promise.all(
    buckets.map((b) =>
      pb()
        .collection("posts")
        .getList(1, 1, { filter: `created>=${q(b.start)} && created<${q(b.end)}`, requestKey: rk() })
        .then((r) => r.totalItems)
        .catch(() => 0)
    )
  );
  return buckets.map((b, i) => ({ day: b.label, count: counts[i] }));
}

/* ---------- 举报处理面板 ---------- */

/**
 * 全量举报（管理员）：-created 新在前；可选按处置状态筛选。
 * listRule 的 isAdmin 分支放行全量（探针 P5 实证 A 读到非本人举报）。
 * 远程/查询失败抛错（面板要看到真错误，不静默空列表）。
 */
export async function listAllReports(status?: ReportStatus): Promise<ReportRecord[]> {
  await requireRemote();
  const filter = status ? `status=${q(status)}` : "";
  const rows = await listRows("reports", filter, "-created");
  return parseRows(reportSchema, rows);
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
    // 硬删一旦处置错了就再也找不回来。原因取举报理由+补充说明，作者通知里看得到
    await moderatePost(
      row.id,
      "remove",
      `举报处置：${report.reason}${report.detail ? "（" + report.detail + "）" : ""}`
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

/* ---------- 敏感词面板 ---------- */

/** 全量敏感词（管理员）：listRule = ADMIN（探针实证非管理员得 200-空，管理员得全量） */
export async function listSensitiveWords(): Promise<SensitiveWord[]> {
  await requireRemote();
  const rows = await listRows("sensitive_words", "", "-created");
  return parseRows(sensitiveWordSchema, rows);
}

/**
 * 新增敏感词。返回 true = 成功；false = 该词已存在（UNIQUE(word) 冲突幂等，
 *   UI 提示「该词已存在」而非报错）。判定必走 isUniqueConflict（PB 响应无 "UNIQUE" 字样，
 *   code 在 data.word.code=validation_not_unique，批次6 CDP 实证）。
 * 词表放宽不影响 moderation.pb.js（钩子经 $app 直读，豁免 API 规则；P6b 实证含词发帖仍 400）。
 */
export async function addSensitiveWord(word: string, category: SensitiveWordCategory): Promise<boolean> {
  await requireRemote();
  const w = word.trim();
  if (!w) throw new Error("敏感词不能为空");
  try {
    await pb().collection("sensitive_words").create({ word: w, category }, { requestKey: rk() });
    return true;
  } catch (err) {
    if (isUniqueConflict(err)) return false;
    throw err;
  }
}

/** 删除敏感词（deleteRule = ADMIN）；删后 moderation 直读即时生效（无需重启） */
export async function deleteSensitiveWord(id: string): Promise<void> {
  await requireRemote();
  await pb().collection("sensitive_words").delete(id, { requestKey: rk() });
}

/* ---------- 用户管理面板 ---------- */

/**
 * 用户真分页（批次13 问题1：面板挂载即拉全量，替代旧 searchUsers 的「空查询空态」）。
 * - query 空 = 全量列表（-created 新在前）；非空 = handle~/name~ 模糊匹配（P17 实证语法，
 *   旧 searchUsers 同款 filter 原样迁移）；
 * - 映射走 core.mapUserRow（含 isAdmin/verified/official/isBanned 标记）；
 * - 形状与 listPostsPaged/listCommentsPaged 统一 Paged<T>（UsersPanel「加载更多」续页）。
 * ⚠️ email 仅超管/manageRule 持有者可见（emailVisibility）——面板不展示 email，注明「邮箱仅 /_/ 可见」。
 */
export async function listUsersPaged(
  page: number,
  perPage = 20,
  query = ""
): Promise<Paged<User>> {
  await requireRemote();
  const qw = query.trim();
  const res = await pb()
    .collection("users")
    .getList<Row>(page, perPage, {
      filter: qw ? `handle~${q(qw)} || name~${q(qw)}` : "",
      sort: "-created",
      requestKey: rk(),
    });
  const items = res.items.map(mapUserRow);
  // hidden 迁移后列表返回体不含特权位 → 管理员批量通道 overlay（非管理员 403 空表不合并）
  const flags = await fetchUserFlags(items.map((u) => u.id));
  return {
    items: items.map((u) => (flags[u.id] ? { ...u, ...flags[u.id] } : u)),
    totalItems: res.totalItems,
    page: res.page,
    totalPages: res.totalPages,
  };
}

/**
 * 切换用户特权标记（verified 邮箱验证 / official 认证徽章 / isAdmin 管理员指认）。
 * 2026-11-22 D1：hidden 字段非超管 API 写入被 PB 剥离（200 静默无效）→ 改走
 * /api/lemo/set-user-flag 管理员通道（hook 实时判 admin + app.save 直写）。
 * 失败抛错（面板乐观更新回滚 + toast）。
 */
export async function setUserFlag(id: string, flag: UserFlag, value: boolean): Promise<void> {
  await requireRemote();
  await privilegedPatch(id, { [flag]: value });
}

/** D1 通道：五特权键白名单写（isAdmin/official/verified/isBanned/bannedUntil）。 */
async function privilegedPatch(id: string, patch: Record<string, unknown>): Promise<void> {
  const token = pb().authStore.token;
  if (!token) throw new Error("登录状态已失效，请重新登录");
  const res = await fetch(`${apiConfig.pbUrl}/api/lemo/set-user-flag`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ id, patch }),
  });
  const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || !j?.ok) throw new Error(j?.error || `特权标记写入失败（${res.status}）`);
}

/**
 * 封禁 / 解封用户（选时长，到期自动解封）。
 * - duration=null：解封（isBanned:false）。⚠️ 不清 bannedUntil——authRule 布尔短路
 *   （isBanned != true → 放行），残留日期无害，且规避 DateField 空值边角。
 * - duration=day/week/month：bannedUntil = now + 对应天数（UTC 空格形）；
 * - duration=forever：bannedUntil = 远未来哨兵 2099。
 * 封禁后目标登录被 authRule 拦（403 无 token，BAN-1 实证）；到期 bannedUntil<@now 自动放行（BAN-2）。
 */
export async function setUserBan(id: string, duration: BanDuration | null): Promise<void> {
  await requireRemote();
  if (duration === null) {
    await privilegedPatch(id, { isBanned: false });
    return;
  }
  const meta = banDurations.find((b) => b.key === duration);
  const until = !meta || meta.days === null ? FOREVER : fmtPB(new Date(Date.now() + meta.days * 86400000));
  await privilegedPatch(id, { isBanned: true, bannedUntil: until });
}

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

/* ---------- 公告面板 + 首页横幅公开读 ---------- */

/** 全量公告（管理员后台列表）：-created 新在前 */
export async function listAnnouncementsAdmin(): Promise<Announcement[]> {
  await requireRemote();
  const rows = await listRows("announcements", "", "-created");
  return parseRows(announcementSchema, rows);
}

/** 发布公告（createRule = ADMIN，ANN-3 实证）；title 必填，body 选填纯文本，pinned 置顶 */
export async function publishAnnouncement(title: string, body: string, pinned: boolean): Promise<Announcement> {
  await requireRemote();
  const t = title.trim();
  if (!t) throw new Error("公告标题不能为空");
  const rec = await pb()
    .collection("announcements")
    .create({ title: t, body: body.trim(), pinned }, { requestKey: rk() });
  return (
    parseRow(announcementSchema, rec) ?? {
      id: String(rec.id),
      title: t,
      body: body.trim() || undefined,
      pinned,
    }
  );
}

/** 置顶 / 取消置顶（updateRule = ADMIN）；首页横幅只显最新一条 pinned=true */
export async function toggleAnnouncementPin(id: string, pinned: boolean): Promise<void> {
  await requireRemote();
  await pb().collection("announcements").update(id, { pinned }, { requestKey: rk() });
}

/** 删除公告（deleteRule = ADMIN） */
export async function deleteAnnouncement(id: string): Promise<void> {
  await requireRemote();
  await pb().collection("announcements").delete(id, { requestKey: rk() });
}

/**
 * 首页横幅公开读：最新一条 pinned=true 公告（app/page.tsx RSC 匿名取数）。
 * ⚠️ 与上述管理函数不同——**容错优先**（横幅是首页可选增强，不可因它崩首页）：
 *   离线 / 无置顶公告 / 查询失败一律返回 null（不显横幅）。listRule="" 公开，服务端匿名可读。
 */
export async function getActiveAnnouncement(): Promise<Announcement | null> {
  if (!(await remoteBoot())) return null;
  try {
    const row = await pb()
      .collection("announcements")
      .getFirstListItem<Row>(`pinned=true`, { sort: "-created", requestKey: rk() });
    return parseRow(announcementSchema, row);
  } catch {
    return null; // 无置顶公告（404）/ 网络异常 → 不显横幅
  }
}

/** B7 运维观测痕（ops_snapshots，仅管理员）：observe/drill/cdn 三类，新在前 */
export interface OpsSnapshotRow {
  id: string;
  kind: "observe" | "drill" | "cdn";
  sha: string;
  payload: Record<string, unknown>;
  created?: string;
}
export async function listOpsSnapshots(limit = 20): Promise<OpsSnapshotRow[]> {
  await requireRemote();
  const rows = await listRows("ops_snapshots", "", "-created");
  return rows.slice(0, limit).map((r) => ({
    id: String(r.id ?? ""),
    kind: (r.kind as OpsSnapshotRow["kind"]) ?? "observe",
    sha: String(r.sha ?? ""),
    payload: (r.payload as Record<string, unknown>) ?? {},
    created: typeof r.created === "string" ? r.created : undefined,
  }));
}

/* ---------- 内容编辑：机体索引 / 改件 / 预拼装型号（「内容」页签） ----------
   写权限服务端兜底：kits=isAdmin（迁移 1796400000）；mod_parts=本人||isAdmin
   （1793770001）；build_models=isAdmin（1796400001）。错误语义同本域总纲：
   远程 only 抛真错，面板 toast 真因；400/404 一并当拒绝（红线10）。 */

/** 机体列表（名称升序，录入/编辑共用） */
export async function listKitsAdmin(): Promise<Kit[]> {
  await requireRemote();
  return parseRows(kitSchema, await listRows("kits", "", "name"));
}

export interface KitInput {
  name: string;
  brand?: string;
  /** null=清空等级（select 空值语义） */
  grade?: KitGrade | null;
  scale?: string;
  intro?: string;
}

/** 机体新增/编辑（id=null 新增）；同名 UNIQUE 撞车转可读错误 */
export async function saveKit(id: string | null, input: KitInput): Promise<Kit> {
  await requireRemote();
  const name = input.name.trim();
  if (!name) throw new Error("机体名称不能为空");
  const body: Row = {
    name,
    brand: (input.brand ?? "").trim(),
    scale: (input.scale ?? "").trim(),
    intro: (input.intro ?? "").trim(),
  };
  if (input.grade !== undefined) body.grade = input.grade;
  try {
    const rec = id
      ? await pb().collection("kits").update(id, body, { requestKey: rk() })
      : await pb().collection("kits").create(body, { requestKey: rk() });
    return parseRow(kitSchema, rec) ?? { id: String(rec.id), name };
  } catch (err) {
    if (isUniqueConflict(err)) throw new Error("已存在同名机体，请改名称后重试");
    throw err;
  }
}

/** 改件管理列表行（全状态可见——listRule isAdmin 豁免；效果图三档原始行派生） */
export interface AdminModPartRow {
  id: string;
  title: string;
  authorId: string;
  authorName?: string;
  status: "draft" | "published" | "hidden";
  license: ModPartLicense;
  category?: string;
  intro?: string;
  fitText?: string;
  coverFocus?: [number, number];
  effectPhotos: ModelPhoto[];
  created?: string;
}

export async function listModPartsAdmin(): Promise<AdminModPartRow[]> {
  await requireRemote();
  const rows = await listRows("mod_parts", "", "-created");
  const parsed = [];
  for (const raw of rows) {
    const p = parseRow(modPartRowSchema, raw);
    if (p) parsed.push({ raw, p });
  }
  const authorIds = [...new Set(parsed.map((x) => x.p.authorId))];
  const authors = authorIds.length
    ? await listRows("users", authorIds.map((id) => `id=${q(id)}`).join(" || "), "")
    : [];
  const nameById = new Map(authors.map((a) => [String(a.id), String(a.name ?? "")]));
  return parsed.map(({ raw, p }) => ({
    id: String(raw.id),
    title: p.title,
    authorId: p.authorId,
    authorName: nameById.get(p.authorId) || undefined,
    status: p.status,
    license: p.license,
    category: p.category,
    intro: p.intro,
    fitText: p.fitText,
    coverFocus: p.coverFocus,
    effectPhotos: derivePhotoList(raw, "effectPhotos"),
    created: p.created,
  }));
}

export interface ModPartAdminPatch {
  title?: string;
  intro?: string;
  fitText?: string;
  /** 空串=清空门类（select 空值=null） */
  category?: string;
  license?: ModPartLicense;
  /** null=清除取景回落居中 */
  coverFocus?: [number, number] | null;
}

/** 改件文字/授权/取景编辑（管理员代设计师改内容；authorId 不动——钩子回滚改走者） */
export async function adminUpdateModPart(id: string, patch: ModPartAdminPatch): Promise<void> {
  await requireRemote();
  const body: Row = {};
  if (patch.title !== undefined) {
    const t = patch.title.trim();
    if (!t) throw new Error("改件标题不能为空");
    body.title = t;
  }
  if (patch.intro !== undefined) body.intro = patch.intro.trim();
  if (patch.fitText !== undefined) body.fitText = patch.fitText.trim();
  if (patch.category !== undefined) body.category = patch.category.trim() || null;
  if (patch.license !== undefined) body.license = patch.license;
  if (patch.coverFocus !== undefined) body.coverFocus = patch.coverFocus;
  if (!Object.keys(body).length) return;
  await pb().collection("mod_parts").update(id, body, { requestKey: rk() });
}

/** 改件效果图增删（applyPhotoEdit 三路径；失败抛错——管理端不静默假成功） */
export async function adminEditModPartPhotos(id: string, edit: PhotoEdit): Promise<ModelPhoto[]> {
  await requireRemote();
  const row = await applyPhotoEdit("mod_parts", id, edit, "effectPhotos");
  if (!row) throw new Error("效果图保存失败，请重试（既有图片未丢失）");
  return derivePhotoList(row, "effectPhotos");
}

/** 预拼装型号管理行（展示层 CMS + 封面真图派生；coverFilename 供「移除封面」） */
export interface AdminBuildModelRow extends BuildModelCms {
  id: string;
  coverFilename?: string;
}

export async function listBuildModelsAdmin(): Promise<AdminBuildModelRow[]> {
  await requireRemote();
  const rows = await listRows("build_models", "", "modelId");
  const out: AdminBuildModelRow[] = [];
  for (const raw of rows) {
    const p = parseRow(buildModelCmsSchema, raw);
    if (!p) continue;
    const url = derivePhotoUrl(raw, "640x0");
    out.push({
      ...p,
      id: String(raw.id),
      estQuickMinutes: p.estQuickMinutes || undefined,
      cover: { ...p.cover, url: url || undefined },
      coverFilename: derivePhotoList(raw)[0]?.filename,
    });
  }
  return out;
}

export interface BuildModelAdminPatch {
  name?: string;
  series?: string;
  category?: string;
  difficulty?: number;
  integrity?: "verified" | "beta";
  estQuickMinutes?: number;
  partsCount?: number;
  stepsCount?: number;
  sourceNote?: string;
  /** 只存 gradient/emoji/focus——url 是读取端派生，不入库（posts 同款教义） */
  cover?: { gradient: [string, string]; emoji?: string; focus?: [number, number] };
  layout?: { showSeriesRow?: boolean; showScaleRow?: boolean };
}

export async function adminUpdateBuildModel(id: string, patch: BuildModelAdminPatch): Promise<void> {
  await requireRemote();
  const body: Row = {};
  if (patch.name !== undefined) {
    const t = patch.name.trim();
    if (!t) throw new Error("型号名称不能为空");
    body.name = t;
  }
  if (patch.series !== undefined) body.series = patch.series.trim();
  if (patch.category !== undefined) body.category = patch.category.trim();
  if (patch.difficulty !== undefined) {
    if (!Number.isInteger(patch.difficulty) || patch.difficulty < 1 || patch.difficulty > 5) {
      throw new Error("难度须为 1-5 整数");
    }
    body.difficulty = patch.difficulty;
  }
  if (patch.integrity !== undefined) body.integrity = patch.integrity;
  if (patch.estQuickMinutes !== undefined) {
    if (!Number.isInteger(patch.estQuickMinutes) || patch.estQuickMinutes < 0) {
      throw new Error("预计时长须为非负整数（0=不显示）");
    }
    body.estQuickMinutes = patch.estQuickMinutes;
  }
  for (const key of ["partsCount", "stepsCount"] as const) {
    const v = patch[key];
    if (v !== undefined) {
      if (!Number.isInteger(v) || v < 0) throw new Error("零件/步骤数须为非负整数");
      body[key] = v;
    }
  }
  if (patch.sourceNote !== undefined) body.sourceNote = patch.sourceNote.trim();
  if (patch.cover !== undefined) body.cover = patch.cover;
  if (patch.layout !== undefined) body.layout = patch.layout;
  if (!Object.keys(body).length) return;
  await pb().collection("build_models").update(id, body, { requestKey: rk() });
}

/** 预拼装封面上传（单图替换即覆盖；uploadPhoto 静默 null 转真错——管理端教义）。
 *  回读一行取 filename——编辑器「移除封面」需要服务端文件名 */
export async function adminUploadBuildModelCover(
  id: string,
  file: File
): Promise<{ url: string; filename?: string }> {
  await requireRemote();
  const res = await uploadPhoto("build_models", id, file, "photo");
  if (!res) throw new Error("封面上传失败，请重试");
  const row = await pb().collection("build_models").getOne<Row>(id, { requestKey: rk() });
  return { url: res.url, filename: derivePhotoList(row)[0]?.filename };
}

/** 移除封面真图 → 回落渐变+线描占位（纯删除走 photo- 文本值路径） */
export async function adminClearBuildModelCover(id: string, filename: string): Promise<void> {
  await requireRemote();
  const row = await applyPhotoEdit("build_models", id, { keep: [], remove: [filename], add: [] }, "photo");
  if (!row) throw new Error("移除封面失败，请重试");
}
