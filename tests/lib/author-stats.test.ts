import { beforeEach, expect, it, vi } from "vitest";
import { getAuthorHighlight, getAuthorPage } from "@/lib/api/posts/authorStats";

const db = vi.hoisted(() => ({ send: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/config", () => ({ apiConfig: { backend: "pocketbase" } }));
vi.mock("@/lib/mock/users", () => ({ findUserById: () => undefined }));
vi.mock("@/lib/pocketbase", () => ({ pb: () => ({
  send: db.send, collection: () => ({ getList: db.read }),
}) }));
vi.mock("@/lib/api/core", () => ({
  demoLocal: () => false, remoteBoot: async () => true, rk: () => null,
  q: JSON.stringify, overlayAuthors: (posts: unknown[]) => posts,
}));
vi.mock("@/lib/api/posts/queries", () => ({}));
vi.mock("@/lib/api/posts/photos", () => ({
  parsePostRows: (rows: { id: string; legacyId: string }[]) =>
    rows.map(row => ({ id: row.legacyId || row.id })),
}));

beforeEach(() => vi.clearAllMocks());

it("喜欢按互动顺序返回，二次查询跳过已下架的帖子，保留原分页总数", async () => {
  db.send.mockResolvedValueOnce({ ids: ["new", "hidden", "old"], total: 27 });
  db.read.mockResolvedValueOnce({ items: [{ id: "old" }, { id: "new", legacyId: "legacy" }] });
  const result = await getAuthorPage("alice", "likes", 2);
  expect(result).toEqual({ items: [{ id: "legacy" }, { id: "old" }], page: 2, total: 27 });
  expect(db.send).toHaveBeenCalledWith("/api/lemo/author-posts", expect.objectContaining({
    query: { author: "alice", kind: "likes", page: 2 },
  }));
  expect(db.read.mock.calls[0][2].filter).toBe(
    "status='published' && (id=\"new\" || id=\"hidden\" || id=\"old\")",
  );
});

it("代表作二次查询仍按作者和公开状态过滤，下架后不再展示", async () => {
  db.read.mockResolvedValueOnce({ items: [] });
  expect(await getAuthorHighlight("alice", "removed", [])).toBeUndefined();
  expect(db.read.mock.calls[0][2].filter).toBe(
    "status='published' && authorId=\"alice\" && (id=\"removed\")",
  );
});
