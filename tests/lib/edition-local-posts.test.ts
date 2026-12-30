// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { storageKeys } from "@/lib/config";
import { getVisibleLocalPosts, reconcileLocalPosts } from "@/lib/api/posts/local";

const state = vi.hoisted(() => ({ edition: "legacy", owner: "a", list: vi.fn() }));
vi.mock("@/lib/api/core/site-routing", () => ({ get sharedAccount() { return state.edition === "paired"; } }));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(),
  get domesticEdition() { return state.edition === "cn"; },
  get internationalEdition() { return state.edition === "international"; },
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => state.owner,
  pb: () => ({ collection: () => ({ getList: state.list }) }),
}));
vi.mock("@/lib/api/core", () => ({ remoteBoot: async () => true, q: JSON.stringify, rk: () => "test" }));
vi.mock("@/lib/api/posts/photos", () => ({ withPostPhoto: (_r: unknown, p: unknown) => p }));

const posts = [{ id: "secret", authorId: "a" }, { id: "shown", authorId: "b" }];
function seed(edition: string) {
  state.edition = edition;
  localStorage.setItem(storageKeys.localPosts, JSON.stringify(posts));
  localStorage.setItem(storageKeys.pendingLocalPosts, '["secret"]');
  state.list.mockResolvedValue({ items: [{ legacyId: "shown", status: "published" }] });
}
afterEach(() => { localStorage.clear(); vi.clearAllMocks(); });

it.each(["cn", "international", "paired"])("%s 切号、退出及刷新都不展示或对账本机待发帖", async edition => {
  seed(edition);
  for (state.owner of ["a", "b", ""]) {
    expect(getVisibleLocalPosts()).toEqual([posts[1]]);
    expect(await reconcileLocalPosts()).toEqual([]);
    expect(state.list.mock.lastCall?.[2].filter).toBe('legacyId="shown"');
  }
  expect(localStorage.getItem(storageKeys.localPosts)).toBe(JSON.stringify(posts));
  expect(localStorage.getItem(storageKeys.pendingLocalPosts)).toBe('["secret"]');
});

it.each(["{", "null", '[1]', '["secret","shown"]'])("双版没有可确认的公开副本时不查询 %s", async value => {
  seed("cn");
  localStorage.setItem(storageKeys.pendingLocalPosts, value);
  expect(getVisibleLocalPosts()).toEqual([]);
  expect(await reconcileLocalPosts()).toBeNull();
  expect(state.list).not.toHaveBeenCalled();
  expect(localStorage.getItem(storageKeys.pendingLocalPosts)).toBe(value);
});

it("旧版保留本机离线副本及对账", async () => {
  seed("legacy");
  expect(getVisibleLocalPosts()).toEqual(posts);
  expect(await reconcileLocalPosts()).toEqual([]);
  expect(state.list.mock.lastCall?.[2].filter).toContain("secret");
});
