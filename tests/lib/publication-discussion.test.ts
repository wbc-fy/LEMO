// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { publicationLike } from "@/lib/edition/publication-interactions";
import { clearIdentity, connectAccount, loadSession, publicationTransport } from "@/lib/edition/session";
import {
  getCommentEngagement, getCommentEngagementOne, toggleCommentReaction,
} from "@/lib/api/posts/commentReactions";
import { submitReport } from "@/lib/api/reports";
import { addComment, deleteComment, getCommentsPage } from "@/lib/api/posts/comments";

const mock = vi.hoisted(() => ({ owner: "local", send: vi.fn(), boot: vi.fn(), collection: vi.fn() }));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), internationalEdition: true,
  apiConfig: { pbUrl: "http://127.0.0.1:18713" },
}));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ authStore: { save: vi.fn(), clear: vi.fn() }, collection: mock.collection }),
  sessionUserId: () => mock.owner,
}));
vi.mock("@/lib/api/core", () => ({ remoteBoot: mock.boot }));

const subject = "a".repeat(32), revision = "c".repeat(32);
const id = "pub_" + "d".repeat(32);
const session = { subject, revision, admin: false, publicationRead: true, publicationDiscussion: true };
const row = { id: 4, body: "测试", author: "b".repeat(32), created: 1234, status: "published", parent: "", replyTo: "" };
const input = { postId: id, text: " 回复 ", authorName: "国内昵称", replyToHandle: "local" };
const page = () => getCommentsPage(id, "post", 1, 200);
const reply = (data: object) => mock.send.mockResolvedValueOnce(Response.json(data));

beforeEach(async () => {
  mock.owner = "local";
  vi.stubGlobal("fetch", mock.send);
  vi.stubGlobal("location", { origin: "http://localhost:13713" });
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "http://localhost:13713");
  reply(session);
  reply({ webCode: "a".repeat(48) });
  reply({ subject, token: "lweb_test", record: { id: mock.owner } });
  await connectAccount(await loadSession(), () => true);
  mock.send.mockClear();
});
afterEach(() => {
  clearIdentity();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(mock.boot).not.toHaveBeenCalled();
  expect(mock.collection).not.toHaveBeenCalled();
  vi.resetAllMocks();
});

it("评论权限不能代替帖子点赞权限，撤权后旧请求和旧句柄均失效", async () => {
  reply({ ...session, publicationInteractions: true });
  await loadSession();
  const old = publicationTransport()!;
  mock.send.mockClear();
  await expect(publicationLike(old, id, true)).rejects.toThrow();
  await expect(old.send("like", { id, toggle: true })).rejects.toThrow();
  expect(mock.send).not.toHaveBeenCalled();
  reply({ ...session, publicationLikes: true });
  await loadSession();
  expect(old.current()).toBe("");
  const transport = publicationTransport()!;
  mock.send.mockClear();
  for (const toggle of [false, true]) {
    const state = { liked: toggle, likes: Number(toggle) };
    reply(state);
    expect(await publicationLike(transport, id, toggle)).toEqual(state);
    expect(mock.send).toHaveBeenCalledExactlyOnceWith("/v1/publication-like", expect.objectContaining({
      method: "POST", body: JSON.stringify({ id, toggle }), mode: "same-origin", redirect: "error",
      cache: "no-store", headers: expect.objectContaining({ "X-Lemo-Subject": subject, "X-Lemo-Revision": revision }),
    }));
    mock.send.mockClear();
  }
  for (const invalid of ["intl_private", "old_5", "pubc_1"])
    await expect(publicationLike(transport, invalid, true)).rejects.toThrow();
  expect(mock.send).not.toHaveBeenCalled();
  for (const invalid of [{ liked: true, likes: 0 }, { liked: false, likes: -1 }, { liked: false, likes: 2, owner: subject }]) {
    reply(invalid);
    await expect(publicationLike(transport, id, false)).rejects.toThrow();
  }
  let complete!: (value: Response) => void;
  mock.send.mockReturnValueOnce(new Promise<Response>(resolve => { complete = resolve; }));
  const pending = publicationLike(transport, id, true);
  reply(session);
  await loadSession();
  complete(Response.json({ liked: true, likes: 1 }));
  await expect(pending).rejects.toThrow();
  expect(transport.current()).toBe("");
});

it("独立分页只读同源接口，不拉原站作者，子楼保持父楼编号", async () => {
  reply({ totalItems: 2, items: [{ ...row, id: 5, parent: "4", replyTo: subject }, row] });
  const result = await page();
  expect(result).toMatchObject({ page: 1, perPage: 50, totalItems: 2, totalPages: 1,
    items: [{ id: "pubc_5", parentId: "pubc_4" }, { id: "pubc_4", communityAuthor: row.author }] });
  expect(mock.send).toHaveBeenCalledExactlyOnceWith("/v1/publication-discussion", expect.objectContaining({
    body: JSON.stringify({ id, page: 1, perPage: 50 }), mode: "same-origin", redirect: "error",
    headers: expect.objectContaining({ "X-Lemo-Subject": subject, "X-Lemo-Revision": revision }),
  }));
});

it("根评论与回复均先待审，正文不携带原站昵称或资料", async () => {
  reply({ id: 5 });
  expect(await addComment(input)).toMatchObject({ id: "pubc_5", pendingReview: true });
  reply({ id: 6 });
  const result = await addComment({ ...input, parentId: "pubc_4", replyToSubject: row.author });
  expect(result).toMatchObject({ id: "pubc_6", parentId: "pubc_4", pendingReview: true });
  expect(await deleteComment(result.id)).toBe(false);
  for (const targetKind of ["comment", "post"] as const) {
    await expect(submitReport({ targetKind, targetId: targetKind === "post" ? id : result.id,
      postId: id, reason: "other" })).rejects.toThrow("此功能目前还不被支持");
  }
  expect(mock.send.mock.calls.map(([route, options]) => [route, JSON.parse(options.body)])).toEqual([
    ["/v1/publication-reply", { id, body: "回复", parent: "", replyTo: "" }],
    ["/v1/publication-reply", { id, body: "回复", parent: "4", replyTo: row.author }],
  ]);
});

it("私稿、旧楼层、外部编号与无效回复不出站", async () => {
  for (const parentId of ["net_4", "old_4", "pubc_04", "pubc_0", "pubc_9007199254740992"])
    await expect(addComment({ ...input, parentId })).rejects.toThrow();
  await expect(addComment({ ...input, postId: "intl_private" })).rejects.toThrow();
  await expect(addComment({ ...input, text: "x".repeat(501) })).rejects.toThrow();
  await expect(addComment({ ...input, replyToSubject: subject })).rejects.toThrow();
  expect(mock.send).not.toHaveBeenCalled();
});

it("缺少任一授权拒绝新请求，同版本撤权重开不复活旧句柄", async () => {
  const old = publicationTransport()!;
  for (const state of [{ ...session, publicationDiscussion: false }, { ...session, publicationRead: false }]) {
    reply(state);
    await loadSession();
    await expect(page()).rejects.toThrow();
    await expect(addComment(input)).rejects.toThrow();
  }
  reply(session);
  await loadSession();
  await expect(old.send("reply", {})).rejects.toThrow();
  expect(mock.send).toHaveBeenCalledTimes(3);
});

it("回复发出后发生换票，迟到回包不作为新会话成功结果且不自动重试", async () => {
  mock.send.mockImplementationOnce(async () => {
    reply({ ...session, revision: "e".repeat(32) });
    await loadSession();
    return Response.json({ id: 7 });
  });
  await expect(addComment(input)).rejects.toThrow();
  expect(mock.send).toHaveBeenCalledTimes(2);
});

it("损坏分页、私有字段、旧编号关联和接口失败均不回落", async () => {
  for (const items of [[{ ...row, owner: "private" }], [row, row], [{ ...row, parent: "old_88" }],
    [{ ...row, status: "draft" }], [{ ...row, parent: "4" }]]) {
    reply({ items, totalItems: items.length });
    await expect(page()).rejects.toThrow();
  }
  mock.send.mockRejectedValueOnce(Error("offline"));
  await expect(page()).rejects.toThrow();
  expect(mock.send).toHaveBeenCalledTimes(6);
});

const commentId = "pubc_4";
const snapshot = { likes: 1, liked: true, reactions: { "👍": 2 }, mine: { "👍": true } };
async function enableInteractions() {
  reply({ ...session, publicationInteractions: true });
  await loadSession();
  mock.send.mockClear();
}

it("仅开放讨论时不推断互动权限，重新授权也不复活旧句柄", async () => {
  expect((await getCommentEngagement(id)).ok).toBe(false);
  await expect(toggleCommentReaction({ postId: id, commentId })).rejects.toThrow();
  expect(mock.send).not.toHaveBeenCalled();
  await enableInteractions();
  const old = publicationTransport()!;
  reply(session);
  await loadSession();
  await enableInteractions();
  await expect(old.send("reaction", {})).rejects.toThrow();
  expect(mock.send).not.toHaveBeenCalled();
});

it("整页与单条只走同源聚合，回包保留国际编号并支持清零", async () => {
  await enableInteractions();
  reply({ items: { "4": snapshot } });
  expect(await getCommentEngagement(id)).toEqual({ ok: true, data: { [commentId]: snapshot } });
  reply({ items: {} });
  expect(await getCommentEngagementOne(id, commentId)).toEqual({
    ok: true, data: { likes: 0, liked: false, reactions: {}, mine: {} },
  });
  expect(mock.send.mock.calls.map(([path, init]) => [path, JSON.parse(init.body)])).toEqual([
    ["/v1/publication-engagement", { id, comment: null }],
    ["/v1/publication-engagement", { id, comment: 4 }],
  ]);
});

it("点赞、表情、举报和删除仅携带必要字段且绑定本次换票", async () => {
  await enableInteractions();
  reply({ active: true });
  expect(await toggleCommentReaction({ postId: id, commentId })).toBe(true);
  reply({ active: false });
  expect(await toggleCommentReaction({ postId: id, commentId, emoji: "👍" })).toBe(false);
  reply({ ok: true });
  expect(await submitReport({ targetKind: "comment", targetId: commentId, postId: id, reason: "other", detail: "线索" })).toBe(true);
  reply({ ok: true });
  expect(await deleteComment(commentId, id)).toBe(true);
  for (const [, init] of mock.send.mock.calls) {
    expect(init.headers).toMatchObject({ "X-Lemo-Subject": subject, "X-Lemo-Revision": revision });
    expect(init.mode).toBe("same-origin");
  }
  expect(mock.send.mock.calls.map(([path, init]) => [path, JSON.parse(init.body)])).toEqual([
    ["/v1/publication-reaction", { id, comment: 4, emoji: "" }],
    ["/v1/publication-reaction", { id, comment: 4, emoji: "👍" }],
    ["/v1/publication-report", { id, comment: 4, body: expect.stringContaining("线索") }],
    ["/v1/publication-remove", { id, comment: 4 }],
  ]);
});

it("错配编号、非法表情及不完整目标不会发请求", async () => {
  await enableInteractions();
  for (const invalid of ["net_4", "pubc_0", "pubc_04", "pubc_9007199254740992", "old_4"]) {
    await expect(toggleCommentReaction({ postId: id, commentId: invalid })).rejects.toThrow();
    expect(await deleteComment(invalid, id)).toBe(false);
    expect((await getCommentEngagementOne(id, invalid)).ok).toBe(false);
  }
  await expect(toggleCommentReaction({ postId: "post", commentId })).rejects.toThrow();
  await expect(toggleCommentReaction({ postId: id, commentId, emoji: "x" })).rejects.toThrow();
  await expect(submitReport({ targetKind: "comment", postId: "other", targetId: commentId, reason: "other" })).rejects.toThrow();
  expect(await deleteComment(commentId)).toBe(false);
  expect(mock.send).not.toHaveBeenCalled();
});

it("非法计数、未授权字段和错误目标整条拒收", async () => {
  await enableInteractions();
  for (const items of [
    { "5": snapshot }, { "04": snapshot }, { "4": { ...snapshot, likes: 0 } },
    { "4": { ...snapshot, owner: "private" } }, { "4": { ...snapshot, mine: { "😂": true } } },
    { "4": { ...snapshot, reactions: { x: 1 } } },
  ]) {
    reply({ items });
    expect((await getCommentEngagementOne(id, commentId)).ok).toBe(false);
  }
  reply({ ok: false });
  expect(await deleteComment(commentId, id)).toBe(false);
});

it("操作中切换账号，拒绝迟到的确认，不自动重试", async () => {
  await enableInteractions();
  mock.send.mockImplementationOnce(() => {
    mock.owner = "other";
    return Response.json({ active: true });
  });
  await expect(toggleCommentReaction({ postId: id, commentId })).rejects.toThrow();
  expect(mock.send).toHaveBeenCalledTimes(1);
});
