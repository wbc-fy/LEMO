// @vitest-environment node
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { openPublicationReader } from "@/lib/edition/publication-client";
import { connectAccount, loadSession } from "@/lib/edition/session";

const mock = vi.hoisted(() => ({ owner: "private-user", send: vi.fn(), pb: vi.fn(), boot: vi.fn() }));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), internationalEdition: true,
  apiConfig: { pbUrl: "http://127.0.0.1:18713" },
}));
vi.mock("@/lib/pocketbase", () => ({
  pb: mock.pb, sessionUserId: () => mock.owner, persistedUserId: () => mock.owner,
}));
vi.mock("@/lib/api/core", () => ({ remoteBoot: mock.boot }));

const subject = "a".repeat(32);
const id = "pub_" + "c".repeat(32), other = "pub_" + "d".repeat(32);
const item = { id, title: "模型", excerpt: "广场", tags: ["教程"], kitId: "kit", status: "published", publishedAt: 123 };
const detail = { item, images: 1, coverIndex: 0 };
const page = { items: [item], page: 1, perPage: 10, totalItems: 1 };
let jpeg: string, revision: string;
let version = 0;
beforeAll(async () => {
  jpeg = (await sharp({ create: { width: 2, height: 2, channels: 3, background: "blue" } })
    .jpeg().toBuffer()).toString("base64");
});
beforeEach(() => {
  revision = (++version).toString(16).padStart(32, "0");
  mock.owner = "private-user";
  vi.stubGlobal("fetch", mock.send);
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "http://localhost:13713");
  vi.stubGlobal("location", { origin: "http://localhost:13713" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(mock.pb).not.toHaveBeenCalled();
  expect(mock.boot).not.toHaveBeenCalled();
  vi.resetAllMocks();
});

async function bind(flags: object = { publicationRead: true }) {
  mock.send.mockResolvedValueOnce(Response.json({ subject, revision, admin: false, ...flags }));
  const session = await loadSession();
  expect(openPublicationReader()).toBeNull();
  mock.pb.mockReturnValueOnce({ authStore: { save: vi.fn() } });
  mock.send.mockResolvedValueOnce(Response.json({ webCode: "a".repeat(48) }))
    .mockResolvedValueOnce(Response.json({ subject, token: "lweb_test", record: { id: mock.owner } }));
  await connectAccount(session, () => true);
  mock.pb.mockClear();
  mock.send.mockClear();
  return openPublicationReader();
}

it("没有明确的读取能力时即使完成换票也不开通", async () => {
  expect(await bind({})).toBeNull();
  expect(mock.send).not.toHaveBeenCalled();
});

it("权限关闭后即使同一版本重新开放，旧读取器仍然失效", async () => {
  const old = (await bind())!;
  for (const publicationRead of [false, true]) {
    mock.send.mockResolvedValueOnce(Response.json({ subject, admin: false, revision, publicationRead }));
    await loadSession();
  }
  expect(openPublicationReader()).not.toBeNull();
  await expect(old.detail(id)).rejects.toThrow();
  expect(mock.send).toHaveBeenCalledTimes(2);
});

it("会话失效后停止取图，超过请求字节上限时不发送", async () => {
  const reader = (await bind())!;
  const ids = Array.from({length: 100}, (_, i) => "甲".repeat(150) + i);
  await expect(reader.kitPosts(ids, null, 1, 10)).rejects.toThrow();
  expect(mock.send).not.toHaveBeenCalled();
  mock.send.mockResolvedValueOnce(Response.json({}, { status: 401 }));
  await expect(reader.detail(id)).rejects.toThrow();
  expect(openPublicationReader()).toBeNull();
  await expect(reader.detail(id)).rejects.toThrow();
  expect(mock.send).toHaveBeenCalledTimes(1);
});

it("同源读取搜索、型号、详情与转码图，每次绑定社区身份和会话版本", async () => {
  const reader = (await bind())!;
  for (const row of [page, page, detail, { id, slot: 0, jpeg }]) mock.send.mockResolvedValueOnce(Response.json(row));
  expect((await reader.searchPostsPaged({ keyword: "模型" })).posts).toEqual([item]);
  expect((await reader.kitPosts("kit", true, 1, 10)).items).toEqual([item]);
  const note = await reader.detail(id);
  expect(note).toMatchObject(detail);
  expect(await note.photo(0)).toBe("data:image/jpeg;base64," + jpeg);
  expect(mock.send.mock.calls.map(([path]) => path)).toEqual([
    "/v1/publication-query", "/v1/publication-query", "/v1/publication-detail", "/v1/publication-image",
  ]);
  for (const [, init] of mock.send.mock.calls) {
    expect(init).toMatchObject({ method: "POST", cache: "no-store", credentials: "same-origin",
      mode: "same-origin", redirect: "error" });
    const headers = new Headers(init.headers);
    expect(headers.get("X-Lemo-Subject")).toBe(subject);
    expect(headers.get("X-Lemo-Revision")).toBe(revision);
    expect(headers.has("authorization")).toBe(false);
    expect(init.body).not.toMatch(/private-user|lweb_test/);
  }
  expect(mock.send.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
    { query: expect.objectContaining({ kind: "search", keyword: "模型" }) },
    { query: { kind: "kit", kitIds: ["kit"], tutorial: true, page: 1, perPage: 10 } },
    { id }, { id, slot: 0 },
  ]);
});

it.each(["撤销能力", "同号换票", "切号"])("%s时丢弃在途图片，旧详情不能重取", async change => {
  const reader = (await bind())!;
  mock.send.mockResolvedValueOnce(Response.json(detail));
  const note = await reader.detail(id);
  mock.send.mockImplementationOnce(async () => {
    if (change === "切号") mock.owner = "another";
    else {
      mock.send.mockResolvedValueOnce(Response.json({ subject, admin: false,
        revision: change === "同号换票" ? "f".repeat(32) : revision, publicationRead: change === "同号换票" }));
      await loadSession();
    }
    return Response.json({ id, slot: 0, jpeg });
  });
  await expect(note.photo(0)).rejects.toThrow();
  mock.send.mockClear();
  await expect(note.photo(0)).rejects.toThrow();
  expect(mock.send).not.toHaveBeenCalled();
});

it("禁止私稿号、错稿、私有字段与越界封面", async () => {
  const reader = (await bind())!;
  await expect(reader.detail("intl_post_private")).rejects.toThrow();
  expect(mock.send).not.toHaveBeenCalled();
  for (const patch of [{ item: { ...item, id: other } }, { item: { ...item, owner: "private-user" } },
    { coverIndex: 1 }, { original: "https://private.invalid" }]) {
    mock.send.mockResolvedValueOnce(Response.json({ ...detail, ...patch }));
    await expect(reader.detail(id)).rejects.toThrow(/^(?![\s\S]*private)/);
  }
});

it("只接受对应位置的 JPEG，错误不泄露地址或回落原站", async () => {
  const reader = (await bind())!;
  mock.send.mockResolvedValueOnce(Response.json(detail));
  const note = await reader.detail(id);
  await expect(note.photo(1)).rejects.toThrow();
  expect(mock.send).toHaveBeenCalledTimes(1);
  const url = "https://private.invalid/original";
  for (const patch of [{ id: other }, { slot: 1 }, { jpeg: url }, { url }]) {
    mock.send.mockResolvedValueOnce(Response.json({ id, slot: 0, jpeg, ...patch }));
    await expect(note.photo(0)).rejects.toThrow(/^(?![\s\S]*private)/);
  }
  mock.send.mockResolvedValueOnce(Response.json({ message: url }, { status: 403 }));
  await expect(reader.detail(id)).rejects.toThrow(/^(?![\s\S]*private)/);
  expect(mock.send).toHaveBeenCalledTimes(6);
});
