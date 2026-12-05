/**
 * 举报记录页（指南 34）纯函数契约：
 * 三态筛选、可公开结论文案（不复述内部备注）、行标题/meta、空态区分、详情字段白名单。
 */
import { describe, expect, it } from "vitest";
import {
  filterReports,
  isReportDone,
  reportConclusion,
  reportCounts,
  reportDetailRows,
  reportEmptyText,
  reportMetaLine,
  reportStatusChip,
  reportTargetNoun,
  reportTitle,
} from "../../src/features/reports/reportsModel";
import type { ReportRecord } from "../../src/lib/types";

const make = (over: Partial<ReportRecord> & { id: string }): ReportRecord => ({
  targetKind: "post",
  targetId: "p1",
  postId: "p1",
  reason: "infringe",
  reporterId: "me",
  status: "pending",
  created: "2026-11-30 09:12:00.000Z",
  ...over,
});

describe("筛选与计数", () => {
  const list = [
    make({ id: "r1", status: "pending" }),
    make({ id: "r2", status: "resolved" }),
    make({ id: "r3", status: "rejected" }),
  ];

  it("处理中 = 非终态；已处理 = 已处置 + 未成立", () => {
    expect(isReportDone("resolved")).toBe(true);
    expect(isReportDone("rejected")).toBe(true);
    expect(isReportDone("pending")).toBe(false);
    expect(filterReports(list, "all").map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
    expect(filterReports(list, "pending").map((r) => r.id)).toEqual(["r1"]);
    expect(filterReports(list, "done").map((r) => r.id)).toEqual(["r2", "r3"]);
  });

  it("计数与筛选结果一致", () => {
    const counts = reportCounts(list);
    expect(counts).toEqual({ all: 3, pending: 1, done: 2 });
    expect(counts.pending).toBe(filterReports(list, "pending").length);
    expect(counts.done).toBe(filterReports(list, "done").length);
  });
});

describe("行文案", () => {
  it("标题取举报原因文案，不把内部口径丢到前端", () => {
    expect(reportTitle(make({ id: "a", reason: "infringe" }))).toBe("侵权抄袭");
  });

  it("meta = 日期 · 类型；缺时间时不伪造", () => {
    const r = make({ id: "b", targetKind: "comment" });
    expect(reportMetaLine(r)).toBe("2026-11-30 · 评论");
    expect(reportMetaLine(make({ id: "c", created: undefined }))).toBe("帖子");
    expect(reportTargetNoun("post")).toBe("帖子");
    expect(reportTargetNoun("comment")).toBe("评论");
    expect(reportTargetNoun("message")).toBe("私信");
  });

  it("状态胶囊：处理中 / 已处理 / 未成立 三态文字区分", () => {
    expect(reportStatusChip("pending")).toEqual({ label: "处理中", tone: "pending" });
    expect(reportStatusChip("resolved")).toEqual({ label: "已处理", tone: "done" });
    expect(reportStatusChip("rejected")).toEqual({ label: "未成立", tone: "rejected" });
  });
});

describe("可公开处理结论", () => {
  it("有 resultNote 就用它（超管填写的举报者可见结论）", () => {
    expect(reportConclusion(make({ id: "d", status: "resolved", resultNote: "已反馈给作品作者。" }))).toBe(
      "已反馈给作品作者。"
    );
  });

  it("无结论按状态给统一说明，且不回落到举报人自己的补充说明", () => {
    expect(reportConclusion(make({ id: "e", status: "pending", detail: "我自己的补充说明" }))).toContain("平台正在核实");
    expect(reportConclusion(make({ id: "f", status: "resolved", detail: "我自己的补充说明" }))).toBe("相关内容已按规则处理。");
    expect(reportConclusion(make({ id: "g", status: "rejected" }))).toContain("未成立");
  });
});

describe("空态与详情字段", () => {
  it("某一栏没有 ≠ 从来没举报过", () => {
    expect(reportEmptyText("all")).toBe("还没有提交过举报");
    expect(reportEmptyText("pending")).toBe("没有处理中的举报");
    expect(reportEmptyText("done")).toBe("还没有已处理的举报");
  });

  it("详情只给可公开字段：不含 handlerId 等内部审核信息", () => {
    const rows = reportDetailRows(
      make({ id: "h", status: "resolved", resultNote: "已处理完毕", handlerId: "admin-secret", detail: "补充一句" })
    );
    const labels = rows.map((r) => r.label);
    expect(labels).toEqual(["举报对象", "举报原因", "提交时间", "处理状态", "我的补充说明", "处理结论"]);
    const text = rows.map((r) => r.value).join(" ");
    expect(text).not.toContain("admin-secret");
    expect(rows.at(-1)?.value).toBe("已处理完毕");
  });
});
