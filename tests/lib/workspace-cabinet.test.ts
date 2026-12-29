import { describe, expect, it } from "vitest";
import { emptyFilters, matches, tagOptions } from "@lemo/cabinet/browse";
import * as legacy from "../../src/features/cabinet/browse";

const item: legacy.FacetModel = {
  modelName: "机甲 Alpha", status: "display", brand: "KitCo", productLine: "A 系列",
  craftNote: "#喷涂-01 机甲", cabinetTags: ["改色", "机甲"],
  note: "#内部", buildLog: ["#工时"],
};

describe("展柜浏览", () => {
  it("访客无法搜索私人记录与状态文案，标签也只从公开字段提取", () => {
    for (const query of ["内部", "工时", "收藏展示"]) {
      expect(legacy.matches(item, emptyFilters, query, true)).toBe(true);
      expect(legacy.matches(item, emptyFilters, query, false)).toBe(false);
    }
    expect(matches(item, emptyFilters, "exhibit", false, "Exhibit")).toBe(false);
    expect(matches(item, emptyFilters, "exhibit", true, "Exhibit")).toBe(true);
    expect(legacy.tagOptions).toBe(tagOptions);
    expect(tagOptions([item, item])).toEqual(["改色", "机甲", "A 系列", "#喷涂-01"]);
  });

  it("筛选维度取交集，标签取并集，品牌只参与品牌筛选和关键词搜索", () => {
    const filters = { statuses: ["display"], brands: ["KitCo"], tags: ["其他", "ALPHA"] };
    expect(matches(item, filters, " kitco ", false)).toBe(true);
    expect(matches(item, { ...filters, statuses: ["done"] }, "", true)).toBe(false);
    expect(matches(item, { ...filters, brands: ["其他"] }, "", true)).toBe(false);
    expect(matches(item, { ...filters, tags: ["KitCo", "工时"] }, "", true)).toBe(false);
  });
});
