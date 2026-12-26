/**
 * R-10 负向回归：公开用户路径不得再走无界 getFullList。
 * 这些用例在改造前会失败（getList 未被调用 / getFullList 被调用），改造后通过。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({
  getList: vi.fn(),
  getFullList: vi.fn(),
  getFirstListItem: vi.fn(),
}));

vi.mock("@/lib/pocketbase", () => ({
  isServer: () => false,
  pbPublic: () => ({ collection: () => backend, files: { getURL: () => "" } }),
  pb: () => ({
    collection: () => backend,
    files: { getURL: () => "" },
  }),
  sessionUserId: () => "u1",
  persistedUserId: () => "u1",
}));

vi.mock("@/lib/api/core", async (original) => {
  const actual = await original<typeof import("@/lib/api/core")>();
  return {
    ...actual,
    remoteBoot: async () => true,
    demoLocal: () => false,
    q: (v: string) => JSON.stringify(v),
    rk: () => "pagination-test",
  };
});

import { getCollectionSetsPage, getOwnedModelsByIds, getOwnedModelsPage, getVirtualCollectiblesPage } from "@/lib/api/cabinet";
import { getCommentsPage } from "@/lib/api/posts/comments";

beforeEach(() => {
  backend.getList.mockReset().mockResolvedValue({ items: [], page: 1, perPage: 24, totalItems: 0, totalPages: 0 });
  backend.getFullList.mockReset().mockResolvedValue([]);
});

describe("R-10 公开展柜分页", () => {
  it("实体藏品走 getList(page, perPage) 而不是 getFullList", async () => {
    await getOwnedModelsPage("owner1", 2, 24);
    expect(backend.getList).toHaveBeenCalledWith(2, 24, expect.objectContaining({
      filter: 'ownerId="owner1"',
      sort: "-created,id",
    }));
    expect(backend.getFullList).not.toHaveBeenCalled();
  });

  it("虚拟收藏与收藏集同样分页，且收藏集只取公开集", async () => {
    await getVirtualCollectiblesPage("owner1", 1, 12);
    expect(backend.getList).toHaveBeenCalledWith(1, 12, expect.objectContaining({ filter: 'ownerId="owner1"' }));
    await getCollectionSetsPage("alice", 1, 12);
    expect(backend.getList).toHaveBeenCalledWith(1, 12, expect.objectContaining({
      filter: 'ownerHandle="alice" && isPublic=true',
    }));
  });

  it("收藏集详情只按引用 id 拉藏品，且过滤 ownerId", async () => {
    await getOwnedModelsByIds("owner1", ["aaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbb", "bad-id"]);
    const call = backend.getFullList.mock.calls[0][0];
    expect(call.cache).toBe("no-store");
    expect(call.filter).toContain('ownerId="owner1"');
    expect(call.filter).toContain('id="aaaaaaaaaaaaaaa"');
    expect(call.filter).toContain('id="bbbbbbbbbbbbbbb"');
    expect(call.filter).not.toContain("bad-id");
  });
});

describe("R-10 改件评论分页", () => {
  it("getCommentsPage 使用 getList 并返回 totalItems", async () => {
    backend.getList.mockResolvedValueOnce({ items: [], page: 1, perPage: 30, totalItems: 87, totalPages: 3 });
    const res = await getCommentsPage("part1", "mod_part", 1, 30);
    expect(backend.getList).toHaveBeenCalledWith(1, 30, expect.objectContaining({
      filter: 'postId="part1" && targetType="mod_part"',
      sort: "created,id",
    }));
    expect(res.totalItems).toBe(87);
    expect(backend.getFullList).not.toHaveBeenCalled();
  });
});

it("帖子评论按创建顺序继续加载，保留旧帖并限制单页数量", async () => {
  backend.getList.mockResolvedValueOnce({ items: [], page: 2, perPage: 200, totalItems: 214, totalPages: 2 });
  const res = await getCommentsPage("post1", "post", 2, 500);
  expect(backend.getList).toHaveBeenCalledWith(2, 200, expect.objectContaining({
    filter: `postId="post1" && (targetType='' || targetType='post')`,
    sort: "created,id",
  }));
  expect(res.totalItems).toBe(214);
});
