// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePublicationContent } from "@/lib/edition/publication-content";
import { clearIdentity, connectAccount, loadSession } from "@/lib/edition/session";
import { getPostById, getPostsByIds, otherAuthorNotes, recordPostView } from "@/lib/api/posts/queries";

const mocks = vi.hoisted(() => ({ boot: vi.fn(), send: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), internationalEdition: true,
  apiConfig: { pbUrl: "http://127.0.0.1:18713" },
}));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ authStore: { save: vi.fn(), clear: vi.fn() } }),
  isServer: () => false, sessionUserId: () => "viewer",
}));
vi.mock("@/lib/api/core", () => ({ remoteBoot: mocks.boot, rowByLegacyId: mocks.read }));

const subject = "a".repeat(32);
const id = "pub_" + "d".repeat(32);
const item = { id, status: "published", title: "模型", excerpt: "文字", tags: ["教程"], kitId: "kit", publishedAt: 123 };
const page = { page: 1, perPage: 10, totalItems: 1, items: [item] };
const detail = { kind: "detail", id } as const;
const search = { kind: "search", keyword: "模型", page: 1, perPage: 10 } as const;
const session = { subject, admin: false, revision: "b".repeat(32), publicationRead: true };
const respond = (body: object) => mocks.send.mockResolvedValueOnce(Response.json(body));

beforeEach(async () => {
  vi.stubGlobal("fetch", mocks.send);
  vi.stubGlobal("location", { origin: "http://localhost:13713" });
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "http://localhost:13713");
  respond(session);
  respond({ webCode: "a".repeat(48) });
  respond({ subject, token: "lweb_test", record: { id: "viewer" } });
  await connectAccount(await loadSession(), () => true);
  mocks.send.mockClear();
});
afterEach(() => {
  cleanup();
  clearIdentity();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("只读详情按封面序号取一张图，同账号同版本撤权立即清空", async () => {
  respond({ item, images: 3, coverIndex: 2 });
  respond({ id, slot: 2, jpeg: "/9j/2Q==" });
  const { result } = renderHook(() => usePublicationContent(detail));
  await waitFor(() => expect(result.current).toMatchObject({
    phase: "ready", data: { item, slot: 2, src: "data:image/jpeg;base64,/9j/2Q==" },
  }));
  respond({ ...session, publicationRead: false });
  await act(async () => { await loadSession(); });
  expect(result.current).toEqual({ phase: "unavailable" });
  expect(mocks.send).toHaveBeenCalledTimes(3);
  respond(session);
  respond({ item, images: 0, coverIndex: null });
  await act(async () => { await loadSession(); });
  await waitFor(() => expect(result.current).toMatchObject({ phase: "ready", data: { src: null } }));
  expect(mocks.send).toHaveBeenCalledTimes(5);
});

it("搜索的迟到回包不能覆盖型号页，关闭后不再返回缓存", async () => {
  let finish!: (value: Response) => void;
  mocks.send.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
  respond(page);
  const { result, rerender } = renderHook((input: Parameters<typeof usePublicationContent>[0]) =>
    usePublicationContent(input), { initialProps: search as Parameters<typeof usePublicationContent>[0] });
  rerender({ kind: "kit", kitIds: ["kit"], tutorial: true, page: 1, perPage: 10 });
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  await act(async () => finish(Response.json(page)));
  expect(result.current).toMatchObject({ phase: "ready", data: { kind: "kit", items: [item] } });
  rerender(null);
  expect(result.current).toEqual({ phase: "idle" });
});

it("保持同一授权不重复查询，切号后旧结果消失", async () => {
  respond(page);
  const { result } = renderHook(() => usePublicationContent(search));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  respond(session);
  await act(async () => { await loadSession(); });
  expect(result.current).toMatchObject({ data: { kind: "search", items: [item] } });
  respond({ ...session, subject: "c".repeat(32) });
  await act(async () => { await loadSession(); });
  expect(result.current).toEqual({ phase: "unavailable" });
  expect(mocks.send).toHaveBeenCalledTimes(3);
});

it("国际展示编号不交给旧详情、批量收藏、浏览上报或本地副本", async () => {
  const before = sessionStorage.getItem("lemo.viewed.v1");
  for (const key of [id, "pub_invalid"]) {
    expect(await getPostById(key)).toBeUndefined();
    expect(await otherAuthorNotes("author", key)).toEqual([]);
    recordPostView(key);
  }
  expect(await getPostsByIds([id, "intl_private"])).toEqual([]);
  expect(sessionStorage.getItem("lemo.viewed.v1")).toBe(before);
  expect(mocks.boot).not.toHaveBeenCalled();
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});
