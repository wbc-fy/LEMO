// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { getComments, getCommentsPage, addComment, subscribeComments } from "@/lib/api/posts/comments";
import { getCommentEngagement, getCommentEngagementOne, toggleCommentReaction } from "@/lib/api/posts/commentReactions";
import { toggleLikePost, toggleFavoritePost, getPostLikers, removePostFavorite, removePostLike } from "@/lib/api/interactions";
import { syncInteraction } from "@/lib/api/core/interaction-sync";

const mock = vi.hoisted(() => ({ boot: vi.fn(), pb: vi.fn(), send: vi.fn() }));
vi.mock("@/lib/config", async original => ({ ...await original<typeof import("@/lib/config")>(), internationalEdition: true }));
vi.mock("@/lib/pocketbase", () => ({ sessionUserId: () => "a", pb: mock.pb }));
vi.mock("@/lib/api/core", () => ({ remoteBoot: mock.boot }));
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

it.each(["pub_" + "a".repeat(32), "pub_bad", "intl_private"])("国际编号 %s 不进入原站互动或重试队列", async postId => {
  vi.stubGlobal("fetch", mock.send);
  const keys = localStorage.length;
  await expect(getComments(postId)).rejects.toThrow();
  await expect(getCommentsPage(postId, "post")).rejects.toThrow();
  await expect(addComment({ postId, text: "回复", authorName: "测试" })).rejects.toThrow();
  (await subscribeComments(postId, vi.fn()))();
  expect(await getCommentEngagement(postId)).toEqual({ ok: false });
  expect(await getCommentEngagementOne(postId, "abc")).toEqual({ ok: false });
  await expect(toggleCommentReaction({ postId, commentId: "abc" })).rejects.toThrow();
  expect(toggleLikePost(postId)).toBe(false);
  expect(toggleFavoritePost(postId)).toBe(false);
  expect(() => removePostFavorite(postId, "a")).toThrow();
  expect(await removePostLike(postId, "a")).toBe(false);
  expect(await getPostLikers(postId)).toEqual([]);
  for (const kind of ["like", "fav"] as const)
    expect(await syncInteraction(kind, postId, true, "a")).toBe(false);
  expect(mock.boot).not.toHaveBeenCalled();
  expect(mock.pb).not.toHaveBeenCalled();
  expect(mock.send).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(keys);
});

it("同名改件、模型和展品沿用原有查询", async () => {
  for (const target of ["mod_part", "kit", "owned"] as const)
    (await subscribeComments("pub_other", vi.fn(), undefined, target))();
  expect(mock.boot).toHaveBeenCalledTimes(3);
});
