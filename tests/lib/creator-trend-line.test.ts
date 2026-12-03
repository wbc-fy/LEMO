import { describe, expect, it } from "vitest";
import { buildTrendLine } from "@/features/modparts/creatorTrendLine";

describe("创作者趋势折线", () => {
  it("单个数据点居中显示", () => {
    expect(buildTrendLine([["2026-12-03", 8]], 8)).toEqual({
      path: "M 300 4",
      dots: [{ x: 300, y: 4 }],
    });
  });

  it("实测零值仍连线，缺失的日期留出断点和间距", () => {
    expect(buildTrendLine([["2026-11-29", 8], ["2026-11-30", 0], ["2026-12-03", 4]], 8)).toEqual({
      path: "M 4 4 L 152 148 M 596 76",
      dots: [{ x: 4, y: 4 }, { x: 152, y: 148 }, { x: 596, y: 76 }],
    });
  });

  it("跨年的连续月份保持相连，缺失年份断开", () => {
    expect(buildTrendLine([["2025-12", 2], ["2026-01", 1]], 2).path).toBe("M 4 4 L 596 76");
    expect(buildTrendLine([["2024", 2], ["2026", 1]], 2).path).toBe("M 4 4 M 596 76");
  });
});
