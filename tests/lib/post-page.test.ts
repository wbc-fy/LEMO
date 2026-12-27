import { beforeEach, expect, it, vi } from "vitest";
import { FEED_POST_FIELDS, FORUM_POST_FIELDS, FORUM_USER_FIELDS } from "@/lib/forumProjection";
import { getPlazaFeedPaged, getPostsPaged } from "@/lib/api/posts/queries";
import { pocketBasePostReader } from "@/lib/api/posts/postPage";
import { q } from "@/lib/api/core";

const { listPage, overlayAuthors } = vi.hoisted(() => ({
  listPage: vi.fn(), overlayAuthors: vi.fn(async rows => rows),
}));
vi.mock("@/lib/api/core", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api/core")>(),
  listPage, overlayAuthors, remoteBoot: async () => true, demoLocal: () => false,
}));

beforeEach(() => vi.clearAllMocks());

it("论坛公开流保留板块转义、精华、分类、关键词和作者覆盖，展示编号不参与排序", async () => {
  const board = '提问"或\\其他';
  listPage.mockResolvedValueOnce({
    page: 2, totalItems: 21, totalPages: 2,
    items: [{
      id: "primary", legacyId: "stable", title: "夹具帖子", kind: "text", board,
      authorId: "user", authorName: "作者", time: "today", lastReplyTime: "today",
      status: "published", covers: [], photo: [],
    }],
  });
  const result = await getPostsPaged({ board, sort: "hot", keyword: "夹具帖子", category: "机甲", page: 2, essenceOnly: true });
  const [collection, page, size, options] = listPage.mock.calls[0];
  expect([collection, page, size]).toEqual(["posts", 2, 20]);
  expect(options).toMatchObject({ sort: "-pinned,-repliesCount,-likes,id", fields: FORUM_POST_FIELDS });
  expect(options.filter).toContain(`status='published' && isAd=false && board=${q(board)} && essence=true`);
  expect(options.filter).toContain("机甲");
  expect(options.filter).toContain("夹具帖子");
  expect(result).toMatchObject({
    paged: true, remote: true, page: 2, totalItems: 21, totalPages: 2, items: [{ id: "stable" }],
  });
  expect(overlayAuthors).toHaveBeenCalledWith(result.items, FORUM_USER_FIELDS);
});

it("广场按时间分页，保留精选广告与广场专属投影，不套用论坛的置顶规则", async () => {
  listPage.mockResolvedValueOnce({ page: 3, totalItems: 30, totalPages: 2, items: [] });
  expect(await getPlazaFeedPaged({ page: 3, perPage: 15 })).toMatchObject({
    page: 3, totalItems: 30, totalPages: 2, items: [], paged: true, remote: true,
  });
  expect(listPage).toHaveBeenCalledWith("posts", 3, 15, {
    filter: "status='published' && (isAd=false || featured=true)", sort: "-time,id", fields: FEED_POST_FIELDS,
  });
  expect(overlayAuthors).toHaveBeenCalledWith([], FORUM_USER_FIELDS);
});

it("读取失败直接交给调用方重试，不伪装成空页", async () => {
  listPage.mockRejectedValueOnce(Error("读取失败"));
  await expect(getPostsPaged()).rejects.toThrow("读取失败");
  expect(overlayAuthors).not.toHaveBeenCalled();
});

it.each([
  ["newest", "-pinned,-time,id"], ["lastReply", "-pinned,-lastReplyTime,id"], ["constructor", "-pinned,-lastReplyTime,id"],
])("无投影时排序 %s 保留并列时的真实主键顺序", async (sort, expected) => {
  const list = vi.fn().mockResolvedValue({ page: 3, items: [], totalPages: 2, totalItems: 7 });
  const readPage = pocketBasePostReader({ quote: q, list, feedFilters: () => [] });
  const result = await readPage({ channel: "forum", board: "全部", sort, category: "", essenceOnly: false, page: 3, perPage: 6, keyword: "" });
  expect(list).toHaveBeenCalledWith(3, 6, { sort: expected, filter: "status='published' && isAd=false" });
  expect(result.totalItems).toBe(7);
});
