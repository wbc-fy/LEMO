import { beforeEach, expect, it, vi } from "vitest";
import { getComments } from "../../src/lib/api/posts/comments";

const backend = vi.hoisted(() => ({ listRows: vi.fn(), getFullList: vi.fn() }));
vi.mock("../../src/lib/api/core", () => ({
  remoteBoot: async () => true,
  demoLocal: () => false,
  q: JSON.stringify,
  rk: () => "test",
  listRows: backend.listRows,
  overlayAuthors: async (rows: unknown[]) => rows,
}));

vi.mock("../../src/lib/pocketbase", () => ({
  pb: () => ({ collection: (name: string) => {
    if (name !== "comments") throw new Error("unexpected collection");
    return backend;
  } }),
}));

beforeEach(() => {
  backend.listRows.mockReset();
  backend.getFullList.mockReset();
});

it("改件评论读取错误可以重试，成功的空列表与错误可区分", async () => {
  backend.getFullList.mockRejectedValueOnce(new Error("offline"));
  backend.getFullList.mockResolvedValueOnce([]);

  await expect(getComments("part-1", "mod_part")).rejects.toThrow("offline");
  await expect(getComments("part-1", "mod_part")).resolves.toEqual([]);
  expect(backend.getFullList).toHaveBeenCalledWith({
    filter: 'postId="part-1" && targetType="mod_part"',
    sort: "created,id",
    requestKey: "test",
  });
});

it("旧帖子调用仍可读取空目标类型的评论并保留失败回落", async () => {
  backend.listRows.mockRejectedValueOnce(new Error("offline"));
  await expect(getComments("post-1")).resolves.toEqual([]);
  expect(backend.listRows).toHaveBeenCalledWith(
    "comments", `postId="post-1" && (targetType='' || targetType='post')`, "created"
  );
});
