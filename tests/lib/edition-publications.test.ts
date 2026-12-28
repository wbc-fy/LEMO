import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Post } from "@/lib/types";
import { addLocalPost, deletePost, publishPost, republishDraft, savePost } from "@/lib/api/posts/publishing";
import { dropServerDraft, isDraftOnServer, saveDraftPost } from "@/lib/api/posts/drafts";
import { connectAccount, loadSession } from "@/lib/edition/session";
import { readPending } from "@/lib/edition/publications";

const mock = vi.hoisted(() => ({
  owner: "private-user", send: vi.fn(), pb: vi.fn(), boot: vi.fn(), compress: vi.fn(),
}));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), internationalEdition: true,
  apiConfig: { pbUrl: "http://127.0.0.1:18713" },
}));
vi.mock("@/lib/pocketbase", () => ({
  pb: mock.pb, sessionUserId: () => mock.owner, persistedUserId: () => mock.owner,
}));
vi.mock("@/lib/api/core", () => ({ remoteBoot: mock.boot }));
vi.mock("@/lib/image", () => ({ compressImageFile: mock.compress }));
vi.mock("@/lib/phoneGate", () => ({ requirePhone: vi.fn() }));

const subject = "a".repeat(32);
const post = {
  id: "intl_post_12345678", title: "模型", board: "广场", excerpt: "图文测试", authorId: "private-user",
  tags: [], covers: [{ gradient: ["#ffffff", "#000000"], url: "private-url" }],
} as unknown as Post;
const rights = JSON.stringify({ version: 1, origin: "own", source: "", grant: "view", agree: true });
const response = (data: object) => Response.json(data);
beforeEach(async () => {
  mock.owner = post.authorId;
  vi.stubGlobal("fetch", mock.send);
  mock.compress.mockImplementation(async (f: File) => f);
  mock.send.mockResolvedValueOnce(response({ subject, admin: false, revision: "a".repeat(32) }));
  const session = await loadSession();
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "http://localhost:13713");
  vi.stubGlobal("location", { origin: "http://localhost:13713" });
  mock.pb.mockReturnValueOnce({ authStore: { save: vi.fn() } });
  mock.send.mockResolvedValueOnce(response({ webCode: "a".repeat(48) }))
    .mockResolvedValueOnce(response({ subject, token: "lweb_test", record: { id: mock.owner } }));
  await connectAccount(session, () => true);
  mock.pb.mockClear();
  mock.send.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(mock.boot).not.toHaveBeenCalled();
  expect(mock.pb).not.toHaveBeenCalled();
  vi.resetAllMocks();
});

it("本人预览绑定稿件版本和账号，拒绝错图且换号后不再取图", async () => {
  const row = { id: post.id, status: "pending", post, updated: 12, images: 2, coverIndex: 1 };
  mock.send.mockResolvedValueOnce(response(row));
  await expect(readPending(post.authorId, post.id, 11)).rejects.toThrow("稿件");
  mock.send.mockResolvedValueOnce(response(row));
  const note = await readPending(post.authorId, post.id, 12);
  expect(note.first).toBe(1);
  mock.send.mockResolvedValueOnce(response({ id: post.id, updated: 12, slot: 0, jpeg: "/9j/AA==" }));
  await expect(note.image(1)).rejects.toThrow("预览");
  mock.owner = "other";
  await expect(note.image(1)).rejects.toThrow("账号");
  expect(mock.send).toHaveBeenCalledTimes(3);
});

it("同源图文失败后保留原编号、图片顺序和封面，重试不重压，不携带国内身份", async () => {
  const images = ["a","b"].map(name => new File([name], name + ".jpg", { type: "image/jpeg" }));
  const send = () => publishPost(post, images, 1, undefined, rights);
  mock.send.mockRejectedValueOnce(Error("断网"));
  await expect(send()).rejects.toThrow("断网");
  mock.send.mockResolvedValueOnce(response({ id: post.id, status: "pending", images: 2, coverIndex: 1 }));
  expect(await send()).toEqual({ mode: "remote", pending: true });
  expect(mock.compress).toHaveBeenCalledTimes(2);
  for (const [path, init] of mock.send.mock.calls) {
    expect(path).toBe("/v1/publications");
    expect(init).toMatchObject({ method: "POST", mode: "same-origin", credentials: "same-origin", redirect: "error" });
    expect(init.headers).toEqual({ "X-Lemo-Subject": subject });
    const metadata = init.body.get("metadata");
    expect(metadata).not.toMatch(/private-|authorId/);
    expect(JSON.parse(metadata)).toMatchObject({ id: post.id, coverIndex: 1 });
    expect(await Promise.all(init.body.getAll("photo").map((f: File) => f.text()))).toEqual(["a","b"]);
  }
});

it("回执异常、无权限或离线时不写国内帖子，也不产生本地已发布副本", async () => {
  mock.send.mockResolvedValueOnce(response({ id: post.id, status: "published" }));
  await expect(publishPost(post, [], 0, undefined, rights)).rejects.toThrow("回执");
  mock.send.mockRejectedValue(Error("断网"));
  await expect(publishPost(post, [], 0, undefined, rights)).rejects.toThrow("断网");
  expect(addLocalPost(post)).toBe(false);
  await expect(savePost(post)).rejects.toThrow();
  expect((await republishDraft(post.id)).ok).toBe(false);
  await expect(deletePost("old_id")).rejects.toThrow();
  expect((await saveDraftPost(post)).ok).toBe(false);
  expect(await isDraftOnServer(post.id)).toBe(false);
  await dropServerDraft("old_id");
  expect(mock.send).toHaveBeenCalledTimes(4);
});

it("社区已换号但共享身份尚未换票时拒绝旧稿写入", async () => {
  mock.send.mockResolvedValueOnce(response({ subject: "z".repeat(32), admin: false, revision: "b".repeat(32) }));
  await loadSession();
  mock.send.mockClear();
  await expect(publishPost(post, [], 0, undefined, rights)).rejects.toThrow("账号");
  expect(mock.send).not.toHaveBeenCalled();
});

it("有附件的图文使用两分钟上限，纯文字仍为十五秒", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  try {
    mock.send.mockRejectedValue(Error("断网"));
    await expect(publishPost(post, [new File(["x"], "a.jpg")], 0, undefined, rights)).rejects.toThrow("断网");
    expect(timeout).toHaveBeenLastCalledWith(120000);
    await expect(publishPost(post, [], 0, undefined, rights)).rejects.toThrow("断网");
    expect(timeout).toHaveBeenLastCalledWith(15000);
  } finally { timeout.mockRestore(); }
});

it("图片处理期间切号直接中止，旧表单不能以新身份提交", async () => {
  mock.compress.mockImplementationOnce(async file => { mock.owner = "new"; return file; });
  await expect(publishPost(post, [new File(["x"], "a.jpg")], 0, undefined, rights)).rejects.toThrow("账号");
  expect(mock.send).not.toHaveBeenCalled();
});
