import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storageKeys } from "../../src/lib/config";
import { getFavoritedPostIds, removePostFavorite, toggleFavoritePost } from "../../src/lib/api/interactions";
import { syncInteraction } from "../../src/lib/api/core";
import { refreshInteractionIds } from "../../src/lib/api/core/interaction-sync";
import { completeInteraction } from "../../src/lib/api/interaction-storage";

const session = vi.hoisted(() => ({
  owner: "alice",
  find: vi.fn(),
  list: vi.fn(),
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
      getFullList: session.list,
      create: session.create,
    }),
  }),
}));

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("window", {
    dispatchEvent: vi.fn(),
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  session.owner = "alice";
  session.find.mockReset();
  session.list.mockReset();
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

  it("明确取消收藏不会在重复点击后再次收藏，也不会影响另一账号", () => {
    expect(toggleFavoritePost("post-a")).toBe(true);
    removePostFavorite("post-a", "alice");
    removePostFavorite("post-a", "alice");
    expect(getFavoritedPostIds()).toEqual([]);
    session.owner = "bob";
    expect(toggleFavoritePost("post-a")).toBe(true);
    expect(() => removePostFavorite("post-a", "alice")).toThrow("登录状态已变化");
    expect(getFavoritedPostIds()).toEqual(["post-a"]);
  });

  it("远程旧快照迟到时保留请求期间已确认的取消操作", async () => {
    toggleFavoritePost("post-a");
    removePostFavorite("post-a", "alice");
    let finish!: (rows: { kind: string; postId: string }[]) => void;
    session.list.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const refresh = refreshInteractionIds("alice", ["fav"]);
    completeInteraction("alice", "fav", "post-a", false);
    finish([{ kind: "fav", postId: "post-a" }]);
    await refresh;
    expect(getFavoritedPostIds()).toEqual([]);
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
