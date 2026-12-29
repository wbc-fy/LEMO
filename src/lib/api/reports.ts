/**
 * 举报域（数据访问层拆分模块，批次6③ 新增）—— reports 集合读写。
 * 服务端约束（迁移 1792528005）：
 *   - create 规则 reporterId = @request.auth.id（必须登录、只能以自己身份举报）；
 *   - UNIQUE(reporterId,targetKind,targetId)：同人同目标只举报一次（并发/双击兜底）；
 *   - update/delete 仅超管：处置流程 = PocketBase 自带 /_/ 后台（零开发），
 *     举报是审计记录，用户不可改不可删（撤回语义暂不提供）；
 *   - list/view 限本人（reporterId = @request.auth.id）→ /me/reports 举报记录页。
 * ⚠️ reports 无 legacyId：纯服务端实体（无离线/mock 对应，follows 先例的第二处
 *   豁免）→ 读取不经 withId，直接用 PB 行 id。
 * ⚠️ targetId/postId 存前端稳定 ID（legacyId，规范 §04.2）：post 举报 targetId=
 *   postId；comment 举报 targetId=评论行 legacyId、postId=父帖或改件（跳转现场用）；
 *   批次12 message 举报 targetId=private_messages 行 id（私信无 legacyId，第三处
 *   豁免）、postId=""（迁移 1792960002 放宽 required）。
 * 防循环规则②：本文件只 import core + 六叶子。
 */
import { publicationTransport } from "../edition/session";
import { pb, sessionUserId } from "../pocketbase";
import { internationalEdition, isPublicationId, reportReasonLabel, reportReasons } from "../config";
import { parsePBDate } from "../utils";
import { parseRows, reportSchema } from "../schemas";
import type { ReportRecord, ReportReason, ReportTargetKind } from "../types";
import { currentOwnerId, isUniqueConflict, listRows, mockReturn, q, remoteBoot, rk } from "./core";

/** submitReport 入参（ReportSheet 组装） */
export interface ReportInput {
  targetKind: ReportTargetKind;
  /** 目标稳定 id：帖子 = postId(legacyId)；评论 = 评论行 legacyId；
   *  私信 = private_messages 行 id（私信无 legacyId，批次12 第三处豁免） */
  targetId: string;
  /** 所属帖子的 legacyId 或改件记录 id。私信举报无所属页面。 */
  postId?: string;
  reason: ReportReason;
  /** 补充说明（选填，服务端 text 列，前端限 reportDetailMax 字） */
  detail?: string;
}

/**
 * 提交举报。远程 only：离线/未登录抛错，由 ReportSheet 捕获 toast——
 * 不做静默假成功（toggleFollow/addComment 同款先例）。
 * 返回 true = 提交成功；false = 该目标此前已举报过（UNIQUE 冲突幂等，
 * UI 提示"已收到举报"而非报错）。
 */
export async function submitReport(input: ReportInput): Promise<boolean> {
  if (internationalEdition && input.targetKind === "post" &&
      (isPublicationId(input.targetId) || isPublicationId(input.postId ?? ""))) {
    const transport = publicationTransport();
    if (!transport?.reports || (input.postId !== undefined && input.postId !== input.targetId))
      throw Error("此功能目前还不被支持");
    const body = [reportReasonLabel(input.reason), input.detail?.trim()].filter(Boolean).join("\n");
    const { flagPublication } = await import("../edition/publication-interactions");
    await flagPublication(transport, input.targetId, body);
    return true;
  }
  if (internationalEdition && input.targetKind === "comment" &&
      (input.targetId.startsWith("pubc_") || /^pub_[a-f0-9]{32}$/.test(input.postId ?? ""))) {
    const transport = publicationTransport();
    if (!transport?.interactions || !input.postId) throw Error("此功能目前还不被支持");
    const body = [reportReasonLabel(input.reason), input.detail?.trim()].filter(Boolean).join("\n");
    const { reportPublicationComment } = await import("../edition/publication-interactions");
    await reportPublicationComment(transport, input.postId, input.targetId, body);
    return true;
  }
  const owner = internationalEdition ? sessionUserId() : null;
  if (!(await remoteBoot())) {
    throw new Error("离线模式无法提交举报，请检查网络后重试");
  }
  if (!sessionUserId()) throw new Error("请先登录后再举报");
  // postId 只对 post/comment 必填（message 举报无所属帖子——批次12 分支）
  if (!input.targetId || (input.targetKind !== "message" && !input.postId)) {
    throw new Error("举报目标缺失，请刷新页面后重试");
  }
  if (internationalEdition && (input.targetKind === "message" ||
      (input.targetKind === "comment" && input.targetId.startsWith("net_")))) {
    const { internationalCall } = await import("../edition/session");
    const id = input.targetKind === "comment" ? input.targetId.slice(4) : input.targetId;
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new Error("举报目标无效");
    if (!owner || owner !== sessionUserId()) throw new Error("登录状态已变化，请重新操作");
    const body = [reportReasonLabel(input.reason), input.detail?.trim()].filter(Boolean).join("\n");
    await internationalCall("/v1/report", { kind: input.targetKind, target: Number(id), body });
    return true;
  }
  try {
    await pb().collection("reports").create({
      targetKind: input.targetKind,
      targetId: input.targetId,
      postId: input.postId ?? "",
      reason: input.reason,
      detail: input.detail?.trim() || "",
      reporterId: currentOwnerId(),
      // 初始处置态写死 pending；后续流转仅超管（updateRule null，服务端兜底）
      status: "pending",
    });
    return true;
  } catch (err) {
    // UNIQUE 冲突 = 同人已举报过该目标（双击/多设备同刻）：幂等返回，不当失败。
    // ⚠️ 判定必须走 isUniqueConflict（字段 code=validation_not_unique）——
    // PB 响应文本不含 "UNIQUE"，字符串 includes 永不命中（批次6 CDP T4 实证）
    if (isUniqueConflict(err)) return false;
    throw err;
  }
}

interface ReportedComment {
  legacyId: string;
  postId: string;
  targetType?: string;
}

/** 评论类型从现存评论读取。评论删除后不再生成现场链接，举报记录仍保留。 */
export async function withReportContextLinks(reports: ReportRecord[]): Promise<ReportRecord[]> {
  const commentIds = [...new Set(reports
    .filter((report) => report.targetKind === "comment" && report.postId)
    .map((report) => report.targetId))];
  const batches = [];
  const batchSize = 80;
  for (let offset = 0; offset < commentIds.length; offset += batchSize) {
    const ids = commentIds.slice(offset, offset + batchSize);
    batches.push(pb().collection("comments").getList<ReportedComment>(1, ids.length, {
      filter: ids.map((id) => `legacyId=${q(id)}`).join(" || "),
      fields: "legacyId,postId,targetType",
      skipTotal: true,
      requestKey: rk(),
    }));
  }
  const results = await Promise.allSettled(batches);
  const comments = new Map(results.flatMap((result) =>
    result.status === "fulfilled" ? result.value.items.map((comment) => [comment.legacyId, comment] as const) : []
  ));
  return reports.map((report) => {
    const id = encodeURIComponent(report.postId);
    if (report.targetKind === "post" && id) return { ...report, contextHref: `/posts/${id}` };
    if (report.targetKind !== "comment") return report;
    const comment = comments.get(report.targetId);
    if (!comment || !id || comment.postId !== report.postId) return report;
    return {
      ...report,
      contextHref: comment.targetType === "owned" ? `/collectibles/${id}#lm-comments`
        : comment.targetType === "kit" ? `/kits/${id}#lm-comments`
        : comment.targetType === "mod_part" ? `/mod-parts/${id}#lm-comments` : `/posts/${id}`,
    };
  });
}

type InternationalReport = {
  id: number; kind: ReportTargetKind; target: number; body: string; created: number; resolved: boolean;
};

// 国际记录没有国内现场链接。先完成国内评论关联，再合并两侧结果，避免把国际编号发给 PB。
async function withInternationalReports(owner: string, records: ReportRecord[]) {
  const { internationalCall } = await import("../edition/session");
  if (sessionUserId() !== owner) throw new Error("登录状态已变化");
  const { items } = await internationalCall<{ items: InternationalReport[] }>("/v1/reports");
  if (sessionUserId() !== owner) throw new Error("登录状态已变化");
  const extra = items.map((item): ReportRecord => {
    const [label, ...lines] = item.body.split("\n");
    const category = reportReasons.find(reason => reason.label === label);
    return {
      id: "net_" + item.id, targetKind: item.kind, targetId: "net_" + item.target,
      reporterId: owner, postId: "", reason: category?.key ?? "other",
      detail: category ? lines.join("\n") : item.body, created: new Date(item.created).toISOString(),
      status: item.resolved ? "resolved" : "pending",
      resultNote: item.resolved ? "国际社区已办结这条举报。" : undefined,
    };
  });
  return [...records, ...extra].sort((a, b) => (parsePBDate(b.created) || 0) - (parsePBDate(a.created) || 0));
}

/**
 * 我的举报记录（/me/reports）：-created 新在前。
 * 服务端 listRule 只放行本人行，无需再过滤 reporterId（带上是为索引命中与语义自明）。
 * 离线/未登录/查询失败 → 空列表（页面显示空态，不崩——getFollowUsers 同款容错）。
 */
export async function getMyReports(): Promise<ReportRecord[]> {
  if (internationalEdition) return getMyReportsStrict().catch(() => []);
  const remote = await remoteBoot();
  if (!remote || !sessionUserId()) return mockReturn<ReportRecord[]>([]);
  try {
    const rows = await listRows("reports", `reporterId=${q(currentOwnerId())}`, "-created");
    return await withReportContextLinks(parseRows(reportSchema, rows));
  } catch {
    return []; // 会话过期 401 / 网络异常：空列表兜底
  }
}

/**
 * 举报记录的可失败版本（指南 34：加载失败要能重试）。
 * 与 getMyReports 的唯一区别是不吞异常——失败抛给页面渲染重试态；
 * 离线/未登录仍返回空数组（那是"没数据"，不是"出错"）。
 */
export async function getMyReportsStrict(): Promise<ReportRecord[]> {
  const remote = await remoteBoot();
  const owner = sessionUserId();
  if (!remote || !owner) return [];
  const rows = await listRows("reports", `reporterId=${q(currentOwnerId())}`, "-created");
  const records = await withReportContextLinks(parseRows(reportSchema, rows));
  return internationalEdition ? withInternationalReports(owner, records) : records;
}

