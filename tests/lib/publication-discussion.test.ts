// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearIdentity, connectAccount, loadSession, publicationTransport } from "@/lib/edition/session";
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
