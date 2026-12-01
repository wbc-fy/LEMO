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
 *   postId；comment 举报 targetId=评论行 legacyId、postId=父帖（跳转现场用）；
 *   批次12 message 举报 targetId=private_messages 行 id（私信无 legacyId，第三处
 *   豁免）、postId=""（迁移 1792960002 放宽 required）。
 * 防循环规则②：本文件只 import core + 六叶子。
 */
import { pb, sessionUserId } from "../pocketbase";
import { parseRows, reportSchema } from "../schemas";
import type { ReportRecord, ReportReason, ReportTargetKind } from "../types";
import { currentOwnerId, isUniqueConflict, listRows, mockReturn, q, remoteBoot } from "./core";

/** submitReport 入参（ReportSheet 组装） */
export interface ReportInput {
  targetKind: ReportTargetKind;
  /** 目标稳定 id：帖子 = postId(legacyId)；评论 = 评论行 legacyId；
   *  私信 = private_messages 行 id（私信无 legacyId，批次12 第三处豁免） */
  targetId: string;
  /** 所属帖子 legacyId（post/comment 必填——举报发生在帖子详情页；
   *  message 无所属帖子，缺省 ""，迁移 1792960002 已放宽 required） */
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
  if (!(await remoteBoot())) {
    throw new Error("离线模式无法提交举报，请检查网络后重试");
  }
  if (!sessionUserId()) throw new Error("请先登录后再举报");
  // postId 只对 post/comment 必填（message 举报无所属帖子——批次12 分支）
  if (!input.targetId || (input.targetKind !== "message" && !input.postId)) {
    throw new Error("举报目标缺失，请刷新页面后重试");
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

/**
 * 我的举报记录（/me/reports）：-created 新在前。
 * 服务端 listRule 只放行本人行，无需再过滤 reporterId（带上是为索引命中与语义自明）。
 * 离线/未登录/查询失败 → 空列表（页面显示空态，不崩——getFollowUsers 同款容错）。
 */
export async function getMyReports(opts?: { strict?: boolean }): Promise<ReportRecord[]> {
  const remote = await remoteBoot();
  if (!remote || !sessionUserId()) {
    if (opts?.strict) throw new Error("无法连接举报记录服务");
    return mockReturn<ReportRecord[]>([]);
  }
  try {
    const rows = await listRows("reports", `reporterId=${q(currentOwnerId())}`, "-created,-id",
      "id,targetKind,targetId,postId,reason,detail,reporterId,status,resultNote,resolvedAt,created");
    return parseRows(reportSchema, rows);
  } catch (error) {
    if (opts?.strict) throw error;
    return []; // 会话过期 401 / 网络异常：空列表兜底
  }
}
