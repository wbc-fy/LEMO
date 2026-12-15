import { expect, it, vi } from "vitest";
import { listModPartsPage } from "@/lib/api/modparts/catalog";
import { kitPosts } from "@/lib/api/posts/queries";

vi.mock("@/lib/api/core", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api/core")>(),
  remoteBoot: async () => false,
  isIntentionalMock: () => true,
}));

vi.mock("@/lib/api/posts/local", () => ({
  getVisibleLocalPosts: () => [
    { id: "other", kitId: "another", tags: ["教程"] },
    { id: "draft", kitId: "sample", status: "draft", tags: ["教程"] },
    { id: "ad", kitId: "sample", isAd: true, tags: ["教程"] },
    { id: "first", kitId: "sample", tags: ["涂装", "教程"] },
    { id: "work", kitId: "sample", tags: ["教程分享"] },
    { id: "second", kitId: "sample", status: "published", tags: ["教程"] },
  ],
}));

it("按完整话题筛选同版本公开内容，排除广告和草稿后再分页", async () => {
  const first = await kitPosts("sample", true, 1, 1);
  expect(first.totalPages).toBe(2);
  expect(first.items.map(p => p.id)).toEqual(["first"]);
  expect((await kitPosts("sample", true, 2, 1)).items.map(p => p.id)).toEqual(["second"]);
  expect((await kitPosts("sample", false, 1, 4)).items.map(p => p.id)).toEqual(["work"]);
});

it("多型号合并作品和教程，空展柜不回落全量内容", async () => {
  const page = await kitPosts(["sample", "another"], null, 1, 3);
  expect(page.totalItems).toBe(4);
  expect(page.items.map(p => p.id)).toEqual(["other", "first", "work"]);
  expect((await kitPosts([], null, 1, 6)).items).toEqual([]);
});

it("改件仅匹配已关联型号，适配多款的改件只展示一次", async () => {
  expect((await listModPartsPage({ kitIds: [] })).parts).toEqual([]);
  const page = await listModPartsPage({ kitIds: ["k2", "k3"] });
  expect(page.parts.map(p => p.id)).toEqual(["mp2"]);
});
