import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storageKeys } from "../../src/lib/config";
import { getFavoritedPostIds, toggleFavoritePost } from "../../src/lib/api/interactions";
import { syncInteraction } from "../../src/lib/api/core";

const session = vi.hoisted(() => ({
  owner: "alice",
  find: vi.fn(),
  create: vi.fn(),
}));
vi.mock("../../src/lib/pocketbase", () => ({
  sessionUserId: () => session.owner || null,
  sessionHandle: () => null,
  remoteAvailable: async () => false,
  isServer: () => false,
  pb: () => ({
    authStore: { token: "test-session-token" },
    collection: () => ({
      getFirstListItem: session.find,
      create: session.create,
    }),
  }),
}));

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  session.owner = "alice";
  session.find.mockReset();
  session.create.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("按账号隔离互动本地状态", () => {
  it("切换账号或登出时不继承上一账号或未标记归属的收藏", () => {
    window.localStorage.setItem(storageKeys.favoritedPosts, JSON.stringify(["legacy"]));
    expect(getFavoritedPostIds()).toEqual([]);
    expect(toggleFavoritePost("post-a")).toBe(true);
    expect(getFavoritedPostIds()).toEqual(["post-a"]);
    session.owner = "bob";
    expect(getFavoritedPostIds()).toEqual([]);
    expect(toggleFavoritePost("post-b")).toBe(true);
    session.owner = "";
    expect(getFavoritedPostIds()).toEqual([]);
    session.owner = "alice";
    expect(getFavoritedPostIds()).toEqual(["post-a"]);
  });

  it("查询途中换号时不发起写入", async () => {
    session.find.mockImplementation(async () => {
      session.owner = "bob";
      throw { status: 404 };
    });
    expect(await syncInteraction("fav", "post-a", true, "alice")).toBe(false);
    expect(session.create).not.toHaveBeenCalled();
  });
});
