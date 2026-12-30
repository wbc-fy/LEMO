import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storageKeys } from "../../src/lib/config";
import { applyPostLikeCountChange, getFavoritedPostIds, getLikedPostIds, getLikeCount, removePostFavorite, removePostLike, toggleFavoritePost, toggleLikePost } from "../../src/lib/api/interactions";
import { syncInteraction } from "../../src/lib/api/core";
import { refreshInteractionIds } from "../../src/lib/api/core/interaction-sync";
import { queueInteraction, readPendingInteractions, completeInteraction } from "../../src/lib/api/interaction-storage";

const session = vi.hoisted(() => ({
  tools: false,
  owner: "alice",
  find: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
}));
vi.mock("../../src/lib/api/core/site-routing", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/lib/api/core/site-routing")>(),
  get toolsOnly() { return session.tools; },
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
  session.tools = false;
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

  it("账号取消喜欢未确认时保留本机点赞与原来的计数", async () => {
    const id = "offline-like";
    toggleLikePost(id);
    expect(getLikeCount(id, 12)).toBe(13);
    expect(await removePostLike(id, "alice")).toBe(false);
    expect(getLikedPostIds()).toContain(id);
    expect(getLikeCount(id, 12)).toBe(13);
  });

  it("游客重复取消喜欢不会重新点赞或重复扣减本机计数", async () => {
    const id = "guest-like";
    session.owner = "";
    toggleLikePost(id);
    expect(await removePostLike(id, null)).toBe(true);
    expect(await removePostLike(id, null)).toBe(true);
    expect(getLikedPostIds()).not.toContain(id);
    expect(getLikeCount(id, 12)).toBe(12);
  });

  it("同账号跨页接收新计数，其他账号的通知不覆盖当前基线", () => {
    const update = (ownerId: string, count: number | null) =>
      applyPostLikeCountChange(JSON.stringify({ ownerId, postId: "shared-note", count }));
    update("alice", 18);
    expect(getLikeCount("shared-note", 12)).toBe(18);
    update("bob", 2);
    expect(getLikeCount("shared-note", 12)).toBe(18);
    update("alice", 17);
    expect(getLikeCount("shared-note", 12)).toBe(17);
    update("alice", null);
    expect(getLikeCount("shared-note", 12)).toBe(12);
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

it("工具端不新建或补发点赞，不清除原账号待办，保留撤销和私人收藏", async () => {
  session.tools = true;
  queueInteraction("alice", "like", "previous", true);
  expect(toggleLikePost("new")).toBe(false);
  expect(getLikedPostIds()).toEqual([]);
  expect(await syncInteraction("like", "previous", true, "alice")).toBe(false);
  expect(session.find).not.toHaveBeenCalled();
  expect(readPendingInteractions("alice", "like")).toEqual({ previous: true });
  session.find.mockRejectedValue({ status: 404 });
  session.create.mockResolvedValue({ id: "favorite" });
  expect(await syncInteraction("like", "previous", false, "alice")).toBe(true);
  expect(await syncInteraction("fav", "new", true, "alice")).toBe(true);
  expect(session.create).toHaveBeenCalledTimes(1);
  expect(session.create.mock.calls[0][0].kind).toBe("fav");
});
