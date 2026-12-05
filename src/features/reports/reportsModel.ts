/**
 * 举报记录页（指南 34 /me/reports）的纯函数与文案。
 * 页面只做壳、Loader 管状态、列表管渲染；筛选/分组/结论文案在这里（带单测）。
 *
 * 口径（指南要求）：
 * - 只展示**可公开**结论：resultNote 是举报者可见结论（内部证据在 report_audit，不在此集合）；
 *   没有结论时按状态给一句统一说明，不复述内部审核备注。
 * - 状态用平台既有三态（pending/resolved/rejected），文案分别文字说明，不只靠颜色。
 * - 三个筛选项：全部 / 处理中 / 已处理（已处理含「已处置」与「未成立」两类终态）。
 */
import type { ReportRecord, ReportStatus } from "@/lib/types";
import { reportReasonLabel } from "@/lib/config";

export type ReportFilter = "all" | "pending" | "done";

export const REPORT_FILTERS: { key: ReportFilter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "pending", label: "处理中" },
  { key: "done", label: "已处理" },
];

/** 终态 = 已处置 / 未成立；其余按处理中算（未知状态按处理中，不谎报已处理） */
export function isReportDone(status: ReportStatus): boolean {
  return status === "resolved" || status === "rejected";
}

export function filterReports(list: ReportRecord[], filter: ReportFilter): ReportRecord[] {
  if (filter === "all") return list;
  if (filter === "pending") return list.filter((r) => !isReportDone(r.status));
  return list.filter((r) => isReportDone(r.status));
}

/** 各筛选项的条数（tab 右侧不显示数字，但空态文案要区分「这一栏没有」与「一条都没有」） */
export function reportCounts(list: ReportRecord[]): Record<ReportFilter, number> {
  const done = list.filter((r) => isReportDone(r.status)).length;
  return { all: list.length, pending: list.length - done, done };
}

/** 目标类型名词（行内「日期 · 类型」的类型位） */
export function reportTargetNoun(kind: ReportRecord["targetKind"]): string {
  if (kind === "post") return "帖子";
  if (kind === "comment") return "评论";
  return "私信";
}

/**
 * 行标题：概念图是「对象/问题」短语（涉嫌冒用设计作品、不当评论…），
 * 即举报原因本身；先用 reason 文案，避免把"举报帖子：xxx"这类内部口径丢到前端。
 */
export function reportTitle(report: ReportRecord): string {
  return reportReasonLabel(report.reason);
}

/** 状态胶囊文案（概念图：处理中=浅粉、已处理=浅灰） */
export function reportStatusChip(status: ReportStatus): { label: string; tone: "pending" | "done" | "rejected" } {
  if (status === "resolved") return { label: "已处理", tone: "done" };
  if (status === "rejected") return { label: "未成立", tone: "rejected" };
  return { label: "处理中", tone: "pending" };
}

/**
 * 第三行「可公开处理结论」：
 * - 有 resultNote → 用它（超管填写、举报者可见的那条）
 * - 否则按状态给统一说明（待处理中 / 已按规则处理 / 经核查未成立）
 * 绝不回落到 detail（那是举报人自己的补充说明，不是平台结论）。
 */
export function reportConclusion(report: ReportRecord): string {
  const note = report.resultNote?.trim();
  if (note) return note;
  if (report.status === "resolved") return "相关内容已按规则处理。";
  if (report.status === "rejected") return "经核查，本次举报未成立。";
  return "平台正在核实，处理结果会更新在这里。";
}

/** 「日期 · 类型」meta 行：日期用 YYYY-MM-DD（概念图口径），缺失则不伪造 */
export function reportMetaLine(report: ReportRecord): string {
  const noun = reportTargetNoun(report.targetKind);
  const day = (report.created ?? "").slice(0, 10);
  return day ? `${day} · ${noun}` : noun;
}

/** 空态文案按筛选区分：某一栏没有 ≠ 从来没举报过 */
export function reportEmptyText(filter: ReportFilter): string {
  if (filter === "pending") return "没有处理中的举报";
  if (filter === "done") return "还没有已处理的举报";
  return "还没有提交过举报";
}

/** 详情面板要展示的字段（只取可公开项：不展示 handlerId / 内部证据） */
export interface ReportDetailRow {
  label: string;
  value: string;
}

export function reportDetailRows(report: ReportRecord): ReportDetailRow[] {
  const rows: ReportDetailRow[] = [
    { label: "举报对象", value: reportTargetNoun(report.targetKind) },
    { label: "举报原因", value: reportReasonLabel(report.reason) },
    { label: "提交时间", value: (report.created ?? "").slice(0, 10) || "—" },
    { label: "处理状态", value: reportStatusChip(report.status).label },
  ];
  const detail = report.detail?.trim();
  if (detail) rows.push({ label: "我的补充说明", value: detail });
  rows.push({ label: "处理结论", value: reportConclusion(report) });
  return rows;
}

/** 举报规则说明（指南：支持查看举报规则，已有时） */
export const REPORT_RULES_NOTE =
  "举报由平台核查后统一处理，处理结论会显示在对应记录里；内容被删除后结论仍可查看。恶意举报可能导致提交权限受限。";
