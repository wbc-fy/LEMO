import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ getFullList: vi.fn(), sessionUserId: vi.fn() }));

vi.mock("@/lib/pocketbase", () => ({
  isServer: () => false,
  pb: () => ({ collection: () => ({ getFullList: mock.getFullList }) }),
  sessionUserId: mock.sessionUserId,
}));
vi.mock("@/lib/api/core", () => ({
  q: (value: string) => JSON.stringify(value),
  remoteBoot: async () => true,
  rk: () => "draft-box",
}));
vi.mock("@/lib/config", async (original) => {
  const actual = await original<typeof import("@/lib/config")>();
  return { ...actual, apiConfig: { ...actual.apiConfig, backend: "pocketbase" } };
});

import { loadMyPosts } from "@/lib/api/posts/queries";

describe("本人草稿查询", () => {
  beforeEach(() => {
    mock.getFullList.mockReset().mockResolvedValue([]);
    mock.sessionUserId.mockReset().mockReturnValue("account-a");
  });

  it("按本人 ID 查询草稿及待审稿件，排除已发布和下架内容", async () => {
    await loadMyPosts("account-a", { draftsOnly: true });
    expect(mock.getFullList).toHaveBeenCalledWith(expect.objectContaining({
      filter: 'authorId="account-a" && (status="draft" || status="pending")',
    }));
  });

  it("会话切换后丢弃旧账号的在途结果", async () => {
    mock.sessionUserId.mockReturnValueOnce("account-a").mockReturnValueOnce("account-b");
    await expect(loadMyPosts("account-a", { draftsOnly: true })).rejects.toThrow("登录状态已变化");
  });
});
