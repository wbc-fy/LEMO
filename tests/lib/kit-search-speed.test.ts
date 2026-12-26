import { afterEach, expect, it, vi } from "vitest";
import { listModPartsPage } from "@/lib/api/modparts/catalog";
import { kitSchema } from "@/lib/schemas";
import { GET } from "@/app/api/kit-titles/route";
import { kitsByIds, searchKits } from "@/lib/api/modparts/kitSearch";

const getList = vi.hoisted(() => vi.fn());
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), apiConfig: { backend: "pocketbase" },
}));
vi.mock("@/lib/pocketbase", () => ({ pb: () => ({ collection: () => ({ getList }) }) }));
vi.mock("@/lib/api/core", () => ({ remoteBoot: async () => true, q: JSON.stringify, rk: () => null, listRows: async () => [] }));
vi.mock("@/lib/liveNotes.server", () => ({
  liveNotes: async () => ({
    a: { name: "A", brand: "甲", title: "甲款", text: "介绍", sourceUrl: "https://example.org/a" },
    b: { name: "B", brand: "乙", title: "乙款", text: "介绍", sourceUrl: "https://example.org/b" },
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  getList.mockReset();
});

it("按页取译名，保留全量旧接口，不下发介绍或无关型号", async () => {
  const request = (ids: string) => GET(new Request("http://localhost/api/kit-titles?ids=" + ids));
  expect(Object.keys(await (await GET(new Request("http://localhost/api/kit-titles"))).json())).toEqual(["a", "b"]);
  const page = await (await request("a,unknown,constructor")).json();
  expect(Object.keys(page)).toEqual(["a"]);
  expect(page.a.title).toBe("甲款");
  expect(page.a).not.toHaveProperty("text");
  expect((await request("a,/")).status).toBe(400);
  expect((await request(Array(31).fill("a").join(","))).status).toBe(400);
});

it("译名与档案并行读取，版本不一致保留原名，详情不再查全库译名", async () => {
  vi.stubGlobal("window", {});
  const fetch = vi.fn((url: string) => GET(new Request("http://localhost" + url)));
  vi.stubGlobal("fetch", fetch);
  const items = [
    { id: "a", name: "A", brand: "甲", sourceUrl: "https://example.org/a" },
    { id: "b", name: "B2", brand: "乙", sourceUrl: "https://example.org/b" },
  ];
  let resolve!: (value: unknown) => void;
  getList.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const read = kitsByIds(["b", "a"], { titles: "page" });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(fetch.mock.calls[0][0]).toBe("/api/kit-titles?ids=b%2Ca");
  resolve({ items });
  const [b, a] = await read;
  expect(b.localizedName).toBeUndefined();
  expect(a.localizedName).toBe("甲款");
  getList.mockResolvedValueOnce({ items });
  await kitsByIds(["a"], { titles: "none" });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("用户取消旧词时中止索引请求，禁止降级为第二次查询", async () => {
  const outer = new AbortController();
  const fetch = vi.fn((_: string, { signal }: RequestInit) => new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(Error("已取消")), { once: true });
  }));
  vi.stubGlobal("fetch", fetch);
  const request = searchKits({ keyword: "模型", catalog: true, brand: "", grade: "", scale: "" }, 1, outer.signal);
  outer.abort();
  await expect(request).rejects.toThrow("已取消");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(getList).not.toHaveBeenCalled();
});

it("适配改件只复用当前型号，缺档失败可重试，切换型号后不沿用上一次的资料", async () => {
  const currentKit = kitSchema.parse({ id: "a", name: "A", brand: "甲" });
  const opts = { kitId: "a", strict: true };
  const offline = Error("加载失败");
  await expect(listModPartsPage({ ...opts, currentKit })).resolves.toMatchObject({ totalItems: 0 });
  expect(getList).not.toHaveBeenCalled();
  getList.mockRejectedValueOnce(offline).mockResolvedValueOnce({ items: [currentKit] });
  await expect(listModPartsPage(opts)).rejects.toBe(offline);
  await expect(listModPartsPage(opts)).resolves.toMatchObject({ totalItems: 0 });
  getList.mockRejectedValueOnce(offline);
  await expect(listModPartsPage({ ...opts, kitId: "b", currentKit })).rejects.toBe(offline);
  expect(getList.mock.calls.at(-1)?.[2].filter).toBe('id="b"');
});
