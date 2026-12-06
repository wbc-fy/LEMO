import { describe, expect, it } from "vitest";
import { analyzeLegacyIds, formatLegacyReport } from "../../scripts/lib/legacyid-core.mjs";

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

  it("无重复 → groups 空", () => {
    const report = analyzeLegacyIds({ collections: { posts: [{ id: "a", legacyId: "a" }] } });
    expect(report.groups).toEqual([]);
    expect(formatLegacyReport(report)).toContain("未发现重复");
  });
});
