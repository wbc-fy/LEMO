// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { addComment, deleteComment, getCommentsPage } from "@/lib/api/posts/comments";
import { getCommentEngagement, getCommentEngagementOne, toggleCommentReaction } from "@/lib/api/posts/commentReactions";

const api = vi.hoisted(() => ({
  edition: "international", call: vi.fn(), send: vi.fn(), collection: vi.fn(), getList: vi.fn(),
  identities: vi.fn(), users: vi.fn(), subject: "a".repeat(32), peer: "b".repeat(32),
}));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(),
  get internationalEdition() { return api.edition === "international"; },
  get domesticEdition() { return api.edition === "cn"; },
}));
vi.mock("@/lib/edition/session", () => ({
  communitySubject: () => api.subject, internationalCall: api.call, resolvePeople: api.identities,
}));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ collection: api.collection, send: api.send }), sessionUserId: () => "domestic-a", sessionHandle: () => "myname",
}));
vi.mock("@/lib/api/core", async () => ({
  ...await import("@/lib/api/core/records"),
  currentOwnerId: () => "domestic-a", remoteBoot: async () => true,
  overlayAuthors: async (items: unknown[]) => items, listRowsByIds: api.users, mapUserRow: (user: unknown) => user,
}));

beforeEach(() => {
  api.edition = "international";
  api.call.mockReset();
  api.send.mockReset();
  api.identities.mockReset().mockResolvedValue({ [api.subject]: "domestic-a", [api.peer]: "domestic-b" });
  api.users.mockReset().mockResolvedValue([
    { id: "domestic-a", handle: "myname", name: "本人" }, { id: "domestic-b", handle: "other", name: "另一位" },
  ]);
  api.collection.mockReset().mockReturnValue({ getList: api.getList });
  api.getList.mockReset().mockImplementation((page: number, perPage: number) => {
    const rows = Array.from({ length: 7 }, (_, i) => ({
      id: "row" + i, legacyId: "cmt_" + i, postId: "item", authorId: "old", authorName: "原作者",
      text: "历史留言", time: "2025-11-22T00:00:00Z",
    }));
    return { items: rows.slice((page - 1) * perPage, page * perPage), totalItems: rows.length,
      page, perPage, totalPages: Math.ceil(rows.length / perPage) };
  });
});

it("国际版新旧评论接页不重不漏，保留回复归属和本人待审状态", async () => {
  const network = [5, 4, 3, 2, 1].map(id => ({
    id, author: api.subject, body: "境外留言", created: 1700000000000 + id,
    parent: id === 5 ? "old_cmt_1" : id === 4 ? "3" : "", replyTo: id === 4 ? api.peer : "",
    status: id === 5 ? "pending" : "published",
  }));
  api.call.mockImplementation((path, { kind, target, page, perPage }) => {
    expect([path, kind, target]).toEqual(["/v1/discussion", "owned", "item"]);
    return { items: network.slice((page - 1) * perPage, page * perPage), totalItems: network.length };
  });
  const pages = await Promise.all([1, 2, 3, 4].map(page => getCommentsPage("item", "owned", page, 3)));
  expect(pages.every(p => p.totalItems === 12 && p.totalPages === 4 && p.items.length === 3)).toBe(true);
  const items = pages.flatMap(p => p.items);
  expect(items.map(c => c.id)).toEqual([
    "net_5", "net_4", "net_3", "net_2", "net_1", "cmt_0", "cmt_1", "cmt_2", "cmt_3", "cmt_4", "cmt_5", "cmt_6",
  ]);
  expect(items[0]).toMatchObject({ authorId: "domestic-a", parentId: "cmt_1", pendingReview: true });
  expect(items[1]).toMatchObject({ parentId: "net_3", replyToHandle: "other" });
  expect(api.identities).toHaveBeenCalledWith([api.subject, api.peer], "toDomestic");
  expect(JSON.stringify(api.getList.mock.calls)).not.toContain("境外留言");
});

it("旧楼、新楼和撤回仅提交对应社区字段，境外失败不转投国内", async () => {
  const input = { postId: "item", target: "kit" as const, text: "评论内容", authorName: "不传实名", replyToHandle: "不传昵称" };
  api.call.mockResolvedValueOnce({ id: 8 }).mockResolvedValueOnce({ id: 9 }).mockResolvedValueOnce({});
  await expect(addComment({ ...input, parentId: "cmt_1" })).resolves.toMatchObject({ id: "net_8", pendingReview: true });
  await addComment({ ...input, parentId: "net_8", replyToSubject: api.peer });
  expect(await deleteComment("net_9")).toBe(true);
  expect(api.call.mock.calls).toEqual([
    ["/v1/reply", { kind: "kit", target: "item", body: "评论内容", parent: "old_cmt_1", replyTo: "" }],
    ["/v1/reply", { kind: "kit", target: "item", body: "评论内容", parent: "8", replyTo: api.peer }],
    ["/v1/remove", { kind: "comment", target: 9 }],
  ]);
  api.call.mockRejectedValueOnce(Error("服务离线"));
  await expect(addComment(input)).rejects.toThrow("服务离线");
  expect(await deleteComment("net_invalid")).toBe(false);
  expect(api.collection).not.toHaveBeenCalled();
  expect(api.send).not.toHaveBeenCalled();
});

it("混合互动合并两侧计数，新评论的表态和单条刷新只走境外", async () => {
  const cell = { likes: 2, liked: true, reactions: {}, mine: {} };
  api.send.mockResolvedValue({ ok: true, counts: { cmt_1: { likes: 3 } } });
  api.call.mockResolvedValueOnce({ items: { 7: cell } }).mockResolvedValueOnce({ active: true }).mockResolvedValueOnce({ items: { 7: cell } });
  await expect(getCommentEngagement("item", "mod_part")).resolves.toMatchObject({
    ok: true, data: { cmt_1: { likes: 3 }, net_7: cell },
  });
  await expect(toggleCommentReaction({ postId: "item", commentId: "net_7", emoji: "👍" })).resolves.toBe(true);
  await expect(getCommentEngagementOne("item", "net_7")).resolves.toEqual({ ok: true, data: cell });
  expect(api.call.mock.calls).toEqual([
    ["/v1/engagement", { target: "item", kind: "mod_part" }],
    ["/v1/reactions", { kind: "comment", target: 7, emoji: "👍" }],
    ["/v1/engagement", { target: "item", comment: 7 }],
  ]);
  expect(api.send).toHaveBeenCalledTimes(1);
  expect(api.collection).not.toHaveBeenCalled();
});

it("国内和原站浏览不访问境外，国内不提交评论", async () => {
  for (const edition of ["legacy", "cn"]) {
    api.edition = edition;
    const page = await getCommentsPage("item", "post", 2, 3);
    expect(page.items.map(c => c.id)).toEqual(["cmt_3", "cmt_4", "cmt_5"]);
  }
  await expect(addComment({ postId: "item", text: "内容", authorName: "用户" })).rejects.toThrow("此功能目前还不被支持");
  expect(api.call).not.toHaveBeenCalled();
});
