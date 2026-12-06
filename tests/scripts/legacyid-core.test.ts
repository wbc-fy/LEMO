import { describe, expect, it } from "vitest";
import { analyzeLegacyIds, checkFinalRows, checkPageMeta, formatLegacyReport } from "../../scripts/lib/legacyid-core.mjs";

describe("R-15 legacyId 只读诊断核心", () => {
  it("识别跨集合重复组/重复行，空 legacyId 不计", () => {
    const report = analyzeLegacyIds({
      collections: {
        posts: [
          { id: "p1", legacyId: "same" },
          { id: "p2", legacyId: "same" },
          { id: "p3", legacyId: "" },
          { id: "p4", legacyId: "unique" },
        ],
        comments: [
          { id: "c1", legacyId: "same" },
          { id: "c2", legacyId: "" },
        ],
      },
    });
    expect(report.summary.duplicateGroups).toBe(1);
    expect(report.summary.duplicateRows).toBe(2);
    expect(report.groups.map((g) => [g.collection, g.legacyId, g.ids.length])).toEqual([
      ["posts", "same", 2],
    ]);
    expect(formatLegacyReport(report)).toContain("legacyId=\"same\"");
  });

  it("分页元数据：items 类型/页码/总数变化分别报错", () => {
    expect(checkPageMeta({ collection: "posts", items: null, totalItems: 0, totalPages: 0, page: 1, firstTotalItems: null })).toMatch(/items/);
    expect(checkPageMeta({ collection: "posts", items: [], totalItems: 10, totalPages: 2, page: 3, firstTotalItems: null })).toMatch(/越过/);
    expect(checkPageMeta({ collection: "posts", items: [], totalItems: 11, totalPages: 3, page: 2, firstTotalItems: 10 })).toMatch(/总数变化/);
    expect(checkPageMeta({ collection: "posts", items: [], totalItems: 10, totalPages: 2, page: 2, firstTotalItems: 10 })).toBeNull();
  });

  it("最终行数：缺行/重复 id/缺 id 报错；第二页不再误用 rows=[]", () => {
    const rows = Array.from({ length: 3 }, (_, i) => ({ id: "id" + i }));
    expect(checkFinalRows({ collection: "posts", rows, totalItems: 4 })).toMatch(/分页不完整/);
    expect(checkFinalRows({ collection: "posts", rows: [rows[0], rows[0]], totalItems: 2 })).toMatch(/id 重复/);
    expect(checkFinalRows({ collection: "posts", rows: [{ id: "" }], totalItems: 1 })).toMatch(/缺少记录 id/);
    expect(checkFinalRows({ collection: "posts", rows, totalItems: 3 })).toBeNull();
  });

  it("无重复 → groups 空", () => {
    const report = analyzeLegacyIds({ collections: { posts: [{ id: "a", legacyId: "a" }] } });
    expect(report.groups).toEqual([]);
    expect(formatLegacyReport(report)).toContain("未发现重复");
  });
});
