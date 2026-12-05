/**
 * 解除拉黑的**身份绑定**（V3.1.1）：这条 API 在 await 之后才读 sessionUserId，
 * 不校验就会出现"A 发起的解除落到 B 的黑名单上"。这里直接跑真实调用链
 * （只 mock 网络层），覆盖"调用前已换号"与"查询期间换号"两个窗口。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  user: "u_a" as string | null,
  found: true,
  deleted: [] as string[],
  onFind: null as null | (() => void),
};

vi.mock("../../src/lib/pocketbase", () => ({
  pb: () => ({
    collection: () => ({
      getFirstListItem: async () => {
        state.onFind?.();
        if (!state.found) throw new Error("404");
        return { id: "blk_1" };
      },
      delete: async (id: string) => {
        state.deleted.push(id);
      },
    }),
  }),
  sessionUserId: () => state.user,
  persistedToken: () => "",
}));

vi.mock("../../src/lib/api/core", () => ({
  remoteBoot: async () => true,
  rk: () => "rk",
  q: (value: string) => `"${value}"`,
  isUniqueConflict: () => false,
  listRows: async () => [],
  mapUserRow: (row: unknown) => row,
}));

const { unblockUser } = await import("../../src/lib/api/messages");

beforeEach(() => {
  state.user = "u_a";
  state.found = true;
  state.deleted = [];
  state.onFind = null;
});

describe("unblockUser 身份绑定", () => {
  it("同一身份：正常删除这一行", async () => {
    await unblockUser("u_blocked", "u_a");
    expect(state.deleted).toEqual(["blk_1"]);
  });

  it("调用前已换号 → 抛错且不删（A 的操作不能落到 B）", async () => {
    state.user = "u_b";
    await expect(unblockUser("u_blocked", "u_a")).rejects.toThrow("登录状态已变化");
    expect(state.deleted).toEqual([]);
  });

  it("查询期间换号 → 删除前再次校验，抛错且不删", async () => {
    state.onFind = () => {
      state.user = "u_b";
    };
    await expect(unblockUser("u_blocked", "u_a")).rejects.toThrow("登录状态已变化");
    expect(state.deleted).toEqual([]);
  });

  it("查无行（本就未拉黑）保持幂等成功", async () => {
    state.found = false;
    await expect(unblockUser("u_blocked", "u_a")).resolves.toBeUndefined();
    expect(state.deleted).toEqual([]);
  });

  it("不传 expectedOwnerId 的旧调用方维持原行为（向后兼容）", async () => {
    await unblockUser("u_blocked");
    expect(state.deleted).toEqual(["blk_1"]);
  });
});
