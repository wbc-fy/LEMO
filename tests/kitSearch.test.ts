import { expect, it, vi } from "vitest";
import { brandResults, kitFilter, kitTerms, kitsByIds, matchesKit, searchKits } from "../src/lib/api/modparts/kitSearch";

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

it("发售排序先覆盖完整厂商索引，再分页，缺失日期排最后", async () => {
  const query = { ...blank, line:"", newest:true, scale:"1/100" };
  const rows = Array.from({ length:31 }, (_,i) => ({ ...kit, id:String(i), releaseDate:i ? "2025-01-01" : "" }));
  rows.push({...kit, id:"new", releaseDate:"2026-01-01"});
  expect(brandResults(rows, query, 1).items[0].id).toBe("new");
  expect(brandResults(rows, query, 2).items.at(-1)?.id).toBe("0");
  getList.mockResolvedValueOnce({ items: [], totalItems: 0 });
  await searchKits(query, 1);
  expect(getList).toHaveBeenLastCalledWith(1, 30, expect.objectContaining({ sort:"-releaseDate,name,id", filter:'scale="1/100"' }));
});

it("资料库、品牌筛选和 PB 文字回落复用知识库同义词", () => {
  const query = { ...blank, line: "", keyword: "胸大 白毛" };
  const rows = [{ ...kit, intro: "白发 胸部丰满" }, { ...kit, intro: "白发 微胖" }];
  expect(brandResults(rows, query, 1).items).toEqual([rows[0]]);
  expect(kitFilter(query)).toContain('aliases~"%巨乳%"');
  expect(matchesKit(rows[0], { ...blank, keyword: "large bust" })).toBe(true);
});

it("资料库可用中文译名和原始名称定位同一款", () => {
  const item = { ...kit, name: "HG 1/144 ガンダムアシュタロン" };
  for (const keyword of ["阿斯塔隆高达", "ガンダムアシュタロン"]) {
    expect(matchesKit(item, { ...blank, keyword })).toBe(true);
  }
});
