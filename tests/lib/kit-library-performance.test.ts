import { afterEach, expect, it, vi } from "vitest";
import { libraryCandidates, kitsByIds } from "@/lib/api/modparts/kitSearch";

vi.mock("@/lib/config", async importOriginal => {
  const config = await importOriginal<typeof import("@/lib/config")>();
  return { ...config, apiConfig: { ...config.apiConfig, backend: "auto" } };
});
const getList = vi.hoisted(() => vi.fn());
const getFullList = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pocketbase", () => ({ pb: () => ({ collection: () => ({ getList, getFullList }) }) }));
vi.mock("@/lib/api/core", () => ({
  remoteBoot: async () => true, rk: () => "", q: JSON.stringify,
}));

const blank = { keyword: "", brand: "", scale: "", grade: "", trend: false };
const page = { facets: [{ id: "one" }], lines: [], kind: "exact" };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("同一公开目录合并在途请求，切换排序复用，筛选变化或到期重取", async () => {
  vi.stubGlobal("window", {});
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  const fetch = vi.fn(async () => Response.json(page));
  vi.stubGlobal("fetch", fetch);
  const sorted = { ...blank, sort: "new" };
  await Promise.all([libraryCandidates(blank), libraryCandidates(sorted)]);
  expect(await libraryCandidates(sorted)).toEqual(page);
  expect(fetch).toHaveBeenCalledTimes(1);
  await libraryCandidates({ ...blank, grade: "HG" });
  expect(fetch).toHaveBeenCalledTimes(2);
  now.mockReturnValue(32000);
  await libraryCandidates({ ...blank, grade: "HG" });
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("搜索、走势和失败结果不复用", async () => {
  vi.stubGlobal("window", {});
  const fetch = vi.fn(async () => Response.json(page));
  vi.stubGlobal("fetch", fetch);
  for (const query of [{ ...blank, keyword: "模型" }, { ...blank, trend: true }]) {
    await libraryCandidates(query, []);
    await libraryCandidates(query, []);
  }
  const query = { ...blank, brand: "测试" };
  fetch.mockRejectedValueOnce(Error());
  await expect(libraryCandidates(query)).rejects.toThrow();
  expect(await libraryCandidates(query)).toEqual(page);
  expect(fetch).toHaveBeenCalledTimes(6);
});

it("长列表限制并发、去重并按原顺序恢复", async () => {
  let active = 0, peak = 0;
  getList.mockImplementation(async (_page, _size, { filter }) => {
    peak = Math.max(peak, ++active);
    const ids = [...filter.matchAll(/id="(\d+)"/g)].map(m => m[1]);
    await new Promise(resolve => setTimeout(resolve, ids[0] === "0" ? 20 : 1));
    active--;
    return { items: ids.reverse().map(id => ({ id, name: id })) };
  });
  const ids = Array.from({ length: 121 }, (_, i) => String(i));
  const rows = await kitsByIds([...ids, "1"]);
  expect(rows.map(row => row.id)).toEqual(ids);
  expect(getList).toHaveBeenCalledTimes(5);
  expect(peak).toBe(3);
});

it("索引未配置时调试面板可复用全库资料，保留第 100 条之后的型号与别名", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
  getFullList.mockResolvedValueOnce(Array.from({ length: 128 }, (_, i) => ({
    id: String(i), name: "模型"+i, productNo: "N-"+i, aliases: "别名"+i,
  })));
  const catalog = await libraryCandidates({ ...blank, line: "" });
  expect(catalog.facets).toHaveLength(128);
  expect(catalog.catalogRows).toBe(catalog.facets);
  expect(catalog.catalogRows?.find(k => k.id === "127")).toMatchObject({ productNo:"N-127", aliases:"别名127" });
  expect(getFullList).toHaveBeenCalledTimes(1);
});
