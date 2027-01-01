import { afterEach, expect, it, vi } from "vitest";
import { catalogUrl, packCatalog, unpackCatalog } from "@/lib/kitCatalog";
import { libraryCandidates, kitsByIds } from "@/lib/api/kits/search";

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
  const packed = packCatalog(page.facets, [{ id: "one", name: "one" }], "bank");
  const fetch = vi.fn(async (url: string) => Response.json(url === catalogUrl ? packed : page));
  vi.stubGlobal("fetch", fetch);
  const sorted = { ...blank, sort: "new" };
  await Promise.all([libraryCandidates(blank), libraryCandidates(sorted)]);
  expect(await libraryCandidates(sorted)).toEqual({ ...page, bank: "bank", titles: { entries: {}, until: 31000 } });
  expect(fetch.mock.calls[0][0]).toBe(catalogUrl);
  expect(fetch).toHaveBeenCalledTimes(1);
  await libraryCandidates({ ...blank, grade: "HG" });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0]).toBe("/api/search/kits");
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

it("旧服务或缺列的目录回退 POST，搜索、走势及显式筛选不走公开 GET", async () => {
  vi.stubGlobal("window", {});
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json(page))
    .mockResolvedValueOnce(new Response(null, { status: 405 }));
  vi.stubGlobal("fetch", fetch);
  const now = vi.spyOn(Date,"now").mockReturnValue(1000);
  expect(await libraryCandidates(blank)).toEqual(page);
  expect(await libraryCandidates({ ...blank, literal: false })).toEqual(page);
  expect(fetch).toHaveBeenCalledTimes(2);
  // 同一个空目录在有效期内共用，过期后再核对旧格式 GET 回退。
  now.mockReturnValue(32000);
  expect(await libraryCandidates({ ...blank, literal: false })).toEqual(page);
  await libraryCandidates({ ...blank, trend: true });
  await libraryCandidates({ ...blank, keyword: "白毛" });
  await libraryCandidates({ ...blank, machineCode: "RX" });
  expect(fetch.mock.calls.map(([url, init]) => init.method ?? url)).toEqual([
    catalogUrl, "POST", catalogUrl, "POST", "POST", "POST", "POST",
  ]);
});

it("列式目录还原推荐字段，空值不串列，稀疏译名不附带简介和图片", () => {
  const facets = [{ id: "one" }, { id: "two", brand: "甲", scale: "1/100", line: "高达",
    grade: "MG" as const, machineCode: "RX", productType: "拼装", releaseDate: "2026-01-01", lookKey: "k" }];
  const kits = [{ id: "one", name: "1" }, { ...facets[1], name: "2", brand: "甲", sourceUrl: "src",
    localizedName: "款二", intro: "介绍", imageUrl: "图片" }];
  const json = JSON.stringify(packCatalog(facets, kits, "版本"));
  expect(json).not.toMatch(/介绍|图片/);
  const packed = JSON.parse(json);
  expect(unpackCatalog(packed)).toEqual({ facets, bank: "版本", lines: [], kind: "exact",
    titles: { until: expect.any(Number), entries: { two: { name: "2", title: "款二", brand: "甲", sourceUrl: "src" } } } });
  packed.columns.line.pop();
  expect(() => unpackCatalog(packed)).toThrow();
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
  vi.stubGlobal("window", {});
  const fetch = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetch);
  getFullList.mockResolvedValueOnce(Array.from({ length: 128 }, (_, i) => ({
    id: String(i), name: "模型"+i, productNo: "N-"+i, aliases: "别名"+i,
  })));
  const catalog = await libraryCandidates({ ...blank, line: "" });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(catalog.facets).toHaveLength(128);
  expect(catalog.catalogRows).toBe(catalog.facets);
  expect(catalog.catalogRows?.find(k => k.id === "127")).toMatchObject({ productNo:"N-127", aliases:"别名127" });
  expect(getFullList).toHaveBeenCalledTimes(1);
});
