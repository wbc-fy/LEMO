import PocketBase from "pocketbase";
import { afterEach, expect, it, vi } from "vitest";
import { readKitBatch, searchKits } from "@/lib/api/modparts/kitSearch";

vi.mock("@/lib/pocketbase", () => ({ pb: () => new PocketBase("http://127.0.0.1:1") }));
vi.mock("@/lib/api/core", () => ({ remoteBoot: async () => true, q: JSON.stringify, rk: () => "auto" }));

afterEach(() => vi.unstubAllGlobals());

it("真实 SDK 将详情请求期限和搜索取消信号传至网络层", async () => {
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    return Response.json({ items: [{ id: "version", name: "测试" }], totalItems: 1 });
  });
  vi.stubGlobal("fetch", fetch);
  const detail = new AbortController();
  const query = new AbortController();
  await readKitBatch(["version"], detail.signal);
  await searchKits({ keyword: "test", brand: "", grade: "", scale: "" }, 1, query.signal);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0][1]?.signal).toBe(detail.signal);
  expect(fetch.mock.calls[1][1]?.signal).toBe(query.signal);
});
