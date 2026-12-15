import { expect, it, vi } from "vitest";
import { kitFilter, kitTerms, kitsByIds, matchesKit, searchKits } from "../src/lib/api/modparts/kitSearch";

const { getList } = vi.hoisted(() => ({ getList: vi.fn() }));
vi.mock("../src/lib/pocketbase", () => ({ pb: () => ({ collection: () => ({ getList }) }) }));
vi.mock("../src/lib/api/core", () => ({
  isIntentionalMock: () => false, remoteBoot: async () => true, rk: () => null, q: JSON.stringify,
}));

const blank = { keyword: "", grade: "", scale: "", brand: "" };
const kit = { id: "k", name: "星空 2.0", grade: "MG", scale: "1/100", brand: "乐模", intro: "Star LM-01" } as const;

it("支持中英混输、版本、编号和多字段组合", () => {
  expect(kitTerms(" ＭＧ星空2.0 ")).toEqual(["MG", "星空", "2.0"]);
  expect(matchesKit(kit, { ...blank, keyword: "mg星空 lm-01", brand: "乐", scale: "1/100" })).toBe(true);
  expect(matchesKit(kit, { ...blank, keyword: "star", grade: "RG" })).toBe(false);
  expect(kitFilter({ ...blank, keyword: "星空 LM-01" })).toContain('intro~"%LM-01%"');
  expect(kitFilter({ ...blank, grade: "MG", scale: "1/100" })).toBe('grade="MG" && scale="1/100"');
});

it("资料库按 30 条向后端翻页", async () => {
  getList.mockResolvedValueOnce({ items: [kit], totalItems: 31 });
  const result = await searchKits(blank, 2);
  expect(getList).toHaveBeenCalledWith(2, 30, expect.objectContaining({ sort: "name,id" }));
  expect(result.total).toBe(31);
  expect(result.items[0].name).toBe(kit.name);
});

it("按 ID 查询去重并保留最近使用顺序", async () => {
  getList.mockResolvedValueOnce({ items: [kit, { ...kit, id: "b" }] });
  expect((await kitsByIds(["b", "k", "b", "missing"])).map(r => r.id)).toEqual(["b", "k"]);
});
