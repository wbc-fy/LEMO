import { afterEach, expect, it, vi } from "vitest";
import { catalogUrl, unpackCatalog } from "@/lib/kitCatalog";
import { GET, POST } from "../../src/app/api/search/kits/route";

const { rows, covers, flash } = vi.hoisted(() => {
  const rows = Array.from({ length: 32 }, (_, i) => ({
    id: String(i).padStart(15, "0"), name: (i === 0 ? "女神装置" : i === 1 ? "机娘" : "样机") + i, brand: "测试", updated: "1",
    productNo: "", sourceUrl: "https://example.org/kit", releaseDate: "2026-01-01",
  }));
  const covers = Object.fromEntries(rows.map(({ id, name, brand, productNo }, i) => [id, {
    identity: { name, brand, productNo: i === 31 ? "旧版" : productNo },
    image: "/api/kit-covers/" + id + "-test.jpg", site: "测试",
  }]));
  const flash = Object.fromEntries(rows.map(({ id }, i) => [id + "-test.jpg", { tags: i === 1 ? ["白发", "猫耳"] : ["白发", "猫耳", "御姐"] }]));
  return { rows, covers, flash };
});
vi.mock("../../src/lib/makerCovers", () => ({ allCovers: async () => covers }));
vi.mock("../../src/lib/knowledge/kit-enrichment", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/lib/knowledge/kit-enrichment")>(),
  extraIndex: async () => flash,
}));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("模型公开图集标签在分页前命中，排除错版图片，仅返回公开 ID 和总数", async () => {
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://localhost:19800");
  const fetchRows = vi.fn(async () => Response.json({ items: rows, totalItems: rows.length }));
  vi.stubGlobal("fetch", (url: string) => url.includes("/kit_tag_decisions/") ? Response.json({ items: [], totalPages: 0 }) : fetchRows());
  const search = (keyword: string, page = 1) => POST(new Request("http://localhost/api/search/kits", {
    method: "POST", body: JSON.stringify({ keyword, page, brand: "", grade: "", scale: "" }),
  }));
  expect((await search("普通关键词")).status).toBe(400);
  expect(fetchRows).not.toHaveBeenCalled();
  const first = await (await search("白毛猫耳")).json();
  const second = await (await search("white hair 猫耳", 2)).json();
  expect(first.total).toBe(31);
  expect(second).toEqual({ total: 31, ids: [expect.any(String)] });
  expect(new Set([...first.ids, ...second.ids])).toEqual(new Set(rows.slice(0, 31).map(row => row.id)));
  for (const keyword of ["御姐鸡娘", "御姐机娘", "鸡娘 御姐", "成熟白毛机娘"]) {
    expect(await (await search(keyword)).json()).toEqual({ total: 1, ids: [rows[0].id] });
  }
  expect(await (await search("御姐鸡娘", 2)).json()).toEqual({ total: 1, ids: [] });
  expect(fetchRows).toHaveBeenCalledTimes(1);
  const request = (view: string, brand = "") => POST(new Request("http://localhost/api/search/kits", {
    method: "POST", body: JSON.stringify({ view, keyword: "御姐鸡娘", page: 1, brand, grade: "", scale: "" }),
  }));
  const summary = await (await request("summary")).json();
  expect(summary).toMatchObject({ kind: "exact", total: 1, items: [{id: rows[0].id}] });
  expect(summary.items[0]).toMatchObject({ imageUrl: covers[rows[0].id].image, photoCredit: "测试" });
  expect(summary.items[0]).not.toHaveProperty("sourceUrl");
  expect(summary.items[0]).not.toHaveProperty("text");
  expect((await (await request("library","其他厂商")).json()).facets).toEqual([]);
  const catalog = () => GET(new Request("http://localhost" + catalogUrl));
  const original = await (await POST(new Request("http://localhost/api/search/kits", {
    method: "POST", body: JSON.stringify({ keyword: "", page: 1, view: "library", brand: "", grade: "", scale: "" }),
  }))).json();
  for (let i = 0; i < 2; i++) {
    const response = await catalog();
    expect(response.status).toBe(200);
    expect(unpackCatalog(await response.json())).toEqual({ ...original, titles: { entries: {}, until: expect.any(Number) } });
  }
  expect((await GET(new Request("http://localhost" + catalogUrl + "&keyword=keyword"))).status).toBe(400);
  // 过期查询仍读上一版，后台分页阻塞不能让用户等待，也不触发并发重建。
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now + 61_000);
  let finish!: () => void;
  fetchRows.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve(Response.json({ items: rows, totalItems: rows.length }));
  }));
  try {
    const pages = await Promise.all([search("御姐鸡娘"), search("白发猫耳")]);
    expect((await pages[0].json()).total).toBe(1);
    await vi.waitFor(() => expect(fetchRows).toHaveBeenCalledTimes(3));
  } finally {
    finish?.();
    clock.mockRestore();
  }
});
