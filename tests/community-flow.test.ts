import { describe, expect, it, vi } from "vitest";
import { arrangeFeed, defaultTaste, rankBatch } from "../src/features/feed/recommend";
import type { Post } from "../src/lib/types";

const post = (id: string, authorId: string, likes = 0, tags: string[] = []): Post =>
  ({ id, authorId, likes, tags, repliesCount: 0 } as Post);

describe("发现页排序", () => {
  const a = post("a", "alice", 80);
  const b = post("b", "alice", 20);
  const c = post("c", "bob", 0, ["涂装"]);
  it("优先感兴趣的话题、错开相同作者，保留最新顺序", () => {
    const posts = [a, b, c];
    expect(rankBatch(posts, defaultTaste)).toEqual([a, c, b]);
    expect(rankBatch(posts, { ...defaultTaste, tag: "涂装" })[0]).toBe(c);
    expect(rankBatch(posts, { mode: "最新", tag: "涂装" })).toEqual([a, b, c]);
    expect(posts).toEqual([a, b, c]);
  });
  it("旧作互动衰减，跨页尽量错开作者，只有同作者也不丢帖", () => {
    const fresh = { ...c, time: "2026-12-17" };
    const old = { ...b, time: "2026-11-01" };
    expect(rankBatch([fresh, old], defaultTaste)).toEqual([fresh, old]);
    expect(arrangeFeed([], [[a], [b, c]], defaultTaste, false)).toEqual([a, c, b]);
    expect(arrangeFeed([], [[a], [b]], defaultTaste, false)).toEqual([a, b]);
  });
  it("评论量使用服务端计数，按批次排序不打乱已经看过的笔记", () => {
    const replied = { ...c, repliesCount: 18 };
    const mode = { mode: "讨论", tag: "" } as const;
    expect(arrangeFeed([], [[a, b], [a, replied]], mode, false)).toEqual([a, b, replied]);
    expect(arrangeFeed([], [[a, replied]], mode, false)).toEqual([replied, a]);
  });
  it("推广不参与推荐竞争，本机稿件去重，过滤推广不移除正常作品", () => {
    const ad = { ...post("ad", "ad", 9999), isAd: true };
    expect(arrangeFeed([b], [[ad, a, b]], defaultTaste, false)).toEqual([b, a, ad]);
    expect(arrangeFeed([b], [[ad, a, b]], defaultTaste, true)).toEqual([b, a]);
  });
});

const { getOne, getList, moderatePost } = vi.hoisted(() => ({
  getOne: vi.fn(), getList: vi.fn(), moderatePost: vi.fn(),
}));
vi.mock("@/lib/api/admin/moderation", () => ({ moderatePost }));
vi.mock("@/lib/pocketbase", () => ({ pb: () => ({ collection: () => ({ getList, getOne }) }) }));
vi.mock("@/lib/api/admin/shared", () => ({ requireRemote: async () => undefined }));
vi.mock("@/lib/api/reports", () => ({ withReportContextLinks: (rows: unknown[]) => rows }));
vi.mock("@/lib/api/core", () => ({ q: JSON.stringify, rk: () => null, rowByLegacyId: async () => ({ id: "row" }) }));

it("审核队列从服务端读取指定页，筛选条件同时生效，并拒绝将损坏行显示为空队列", async () => {
  const { reportQueue } = await import("../src/lib/api/admin/governance");
  getList.mockResolvedValueOnce({ items: [], totalPages: 9, totalItems: 201 });
  const page = await reportQueue({ page: 9, status: "pending", oldest: true, kind: "comment", reason: "abuse" });
  expect(getList).toHaveBeenCalledWith(9, 25, expect.objectContaining({
    filter: 'status="pending" && targetKind="comment" && reason="abuse"', sort: "created,id",
  }));
  expect(page.total).toBe(201);
  getList.mockResolvedValueOnce({ items: [{}] });
  await expect(reportQueue({ page: 1, oldest: false })).rejects.toThrow("举报数据不完整");
});

it("已结案的举报不能再次执行删除，作者仅看到标准原因", async () => {
  const { deleteReportTarget } = await import("../src/lib/api/admin/governance");
  const target = { id: "report", targetId: "post-id", targetKind: "post", postId: "post-id",
    status: "pending", reporterId: "peer", reason: "ad", detail: "举报人私人线索" } as const;
  getOne.mockResolvedValueOnce({ ...target, status: "rejected" });
  await expect(deleteReportTarget(target)).rejects.toThrow("已被处理");
  expect(moderatePost).not.toHaveBeenCalled();
  getOne.mockResolvedValueOnce(target);
  await deleteReportTarget(target);
  expect(moderatePost).toHaveBeenCalledWith("row", "remove", "举报处置：垃圾广告");
});
