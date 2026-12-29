import { expect, it, vi } from "vitest";
import { publicationReader } from "@/lib/edition/publication-query";
import { contentGroups } from "@/lib/kitQuery";

const current = () => "session-a";
const note = {
  id: "pub_" + "a".repeat(32), status: "published", title: "扎古涂装", excerpt: "扎古制作步骤",
  tags: ["教程"], kitId: "kit-a", publishedAt: 1_800_000_000_000,
};
const page = { items: [note], page: 1, perPage: 10, totalItems: 1 };
const search = { keyword: "扎古" };

it("笔记搜索传结构化同义词，按服务端总数换算末页", async () => {
  const read = vi.fn(async () => ({ ...page, page: 2, totalItems: 11 }));
  const result = await publicationReader(read, current).searchPostsPaged({ keyword: " 扎古 ", page: 2 });
  expect(read).toHaveBeenCalledExactlyOnceWith({
    kind: "search", keyword: "扎古", groups: contentGroups("扎古"), page: 2, perPage: 10,
  });
  expect(result).toMatchObject({ posts: [note], page: 2, totalPages: 2, totalItems: 11 });
});

it("展柜型号去重，作品和教程按完整标签区分", async () => {
  const work = { ...note, id: "pub_" + "b".repeat(32), tags: ["教程分享"], publishedAt: note.publishedAt - 1 };
  const read = vi.fn().mockReturnValueOnce({ ...page, items: [note, work], totalItems: 2, perPage: 6 })
    .mockReturnValueOnce({ ...page, perPage: 4 }).mockReturnValueOnce({ ...page, items: [work], perPage: 4 });
  const reader = publicationReader(read, current);
  expect(await reader.kitPosts(["kit-a", "kit-b", "kit-a"], null, 1, 6))
    .toMatchObject({ items: [note, work], totalItems: 2, totalPages: 1 });
  expect(read).toHaveBeenCalledWith({ kind: "kit", kitIds: ["kit-a", "kit-b"], tutorial: null, page: 1, perPage: 6 });
  expect((await reader.kitPosts("kit-a", true, 1, 4)).items).toEqual([note]);
  expect((await reader.kitPosts("kit-a", false, 1, 4)).items).toEqual([work]);
});

it("空查询不查全库，越界参数在读取前拒绝", async () => {
  const read = vi.fn();
  const reader = publicationReader(read, current);
  expect((await reader.searchPostsPaged({ keyword: " " })).posts).toEqual([]);
  expect((await reader.kitPosts([], null, 1, 6)).items).toEqual([]);
  for (const perPage of [0, 1.5, 51]) await expect(reader.searchPostsPaged({ ...search, perPage })).rejects.toThrow();
  await expect(reader.kitPosts("kit-a", true, 0, 4)).rejects.toThrow();
  for (const keyword of ["a\u0000b", "\ud800", "字".repeat(129)]) {
    await expect(reader.searchPostsPaged({ keyword })).rejects.toThrow();
  }
  await expect(reader.kitPosts("kit\nx", null, 1, 6)).rejects.toThrow();
  const ids = Array.from({ length: 101 }, (_, i) => "kit-" + i);
  await expect(reader.kitPosts(ids, null, 1, 6)).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
});

it("允许百个型号及单页五十条的上限，搜索允许未绑定型号的笔记", async () => {
  const ids = Array.from({ length: 99 }, (_, i) => "kit-" + i);
  const reader = publicationReader(() => ({ ...page, perPage: 50 }), current);
  expect((await reader.kitPosts([...ids, "kit-a"], true, 1, 50)).items).toEqual([note]);
  const unlinked = publicationReader(() => ({ ...page, items: [{ ...note, kitId: null }], perPage: 1 }), current);
  expect((await unlinked.searchPostsPaged({ ...search, perPage: 1 })).posts[0].kitId).toBeNull();
});

it.each([
  { items: [{ ...note, status: "pending" }] },
  { items: [{ ...note, status: undefined }] },
  { items: [{ ...note, id: "intl_post_original" }] },
  { items: [{ ...note, id: "pub_" + "F".repeat(32) }] },
  { items: [{ ...note, publishedAt: 0 }] },
  { items: [{ ...note, owner: "private-owner" }] },
  { items: [note, note], totalItems: 2 },
  { page: 2 }, { perPage: 9 }, { totalItems: 2 }, { token: "private-ticket" },
])("拒绝非公开内容、未知字段或错误分页 %#", async patch => {
  const reader = publicationReader(() => ({ ...page, ...patch }), current);
  await expect(reader.searchPostsPaged(search)).rejects.toThrow(/^(?![\s\S]*private-)/);
});

it("型号和教程条件必须由整页结果同时满足", async () => {
  const reader = publicationReader(() => page, current);
  await expect(reader.kitPosts("kit-b", null, 1, 10)).rejects.toThrow();
  await expect(reader.kitPosts("kit-a", false, 1, 10)).rejects.toThrow();
});

it("未登录不发送，读取中换号丢弃旧回执，服务失败不回落也不透传原文", async () => {
  let session = "";
  const read = vi.fn(async () => { session = "session-b"; return page; });
  const reader = publicationReader(read, () => session);
  await expect(reader.searchPostsPaged(search)).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
  session = current();
  await expect(reader.searchPostsPaged(search)).rejects.toThrow();
  expect(read).toHaveBeenCalledTimes(1);
  const broken = publicationReader(async () => { throw Error("private-token"); }, current);
  await expect(broken.searchPostsPaged(search)).rejects.toThrow(/^(?![\s\S]*private-)/);
});
