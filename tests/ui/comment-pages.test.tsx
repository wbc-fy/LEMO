// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useCommentPages } from "@/features/feed/useCommentPages";
import { useCommentReply } from "@/features/feed/useCommentReply";
import type { PostComment } from "@/lib/types";

const api = vi.hoisted(() => ({ page: vi.fn(), subscribe: vi.fn(), send: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/api/posts/comments", () => ({
  getCommentsPage: api.page, subscribeComments: api.subscribe, addComment: api.send,
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: api.toast }) }));

const comment = (id: string, parentId = "") => ({ id, parentId, rowId: "row-" + id } as PostComment);
const root = comment("root");
const child = comment("child", root.id);
const page = (items: PostComment[], totalPages = 1) => ({ items, totalPages, totalItems: items.length });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.subscribe.mockResolvedValue(vi.fn());
});
afterEach(cleanup);

it("首屏未返回时已收到删除，迟到的父评论、子回复和重复广播均不能复活", async () => {
  const first = deferred<ReturnType<typeof page>>();
  api.page.mockReturnValueOnce(first.promise);
  const { result } = renderHook(() => useCommentPages("p", "post", []));
  const [, add, remove] = api.subscribe.mock.calls[0];
  await act(async () => {
    remove(root.rowId);
    add(comment("mine"));
    first.resolve(page([child, root, comment("mine")]));
    await first.promise;
  });
  act(() => { add(child); add(root); });
  expect(result.current.comments.map(c => c.id)).toEqual(["mine"]);
});

it("续页失败保留首屏和本人新评论，重试同页不复活已删除的行", async () => {
  api.page.mockResolvedValueOnce(page([root], 2)).mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce(page([child, root, comment("other")], 2));
  const { result } = renderHook(() => useCommentPages("k", "kit", []));
  await waitFor(() => expect(result.current.loadedPage).toBe(1));
  act(() => result.current.loadNext());
  await waitFor(() => expect(result.current.loadState).toBe("error"));
  expect(result.current.comments).toEqual([root]);
  act(() => {
    result.current.removeComment(root.id);
    result.current.appendComment(comment("mine"));
    result.current.retryPage();
  });
  await waitFor(() => expect(result.current.loadedPage).toBe(2));
  expect(api.page.mock.calls.map(c => c[2])).toEqual([1, 2, 2]);
  expect(result.current.comments.map(c => c.id)).toEqual(["mine", "other"]);
});

it("订阅建立前已离开页面，晚到的订阅仍会被解除", async () => {
  const subscribed = deferred<() => void>();
  const stop = vi.fn();
  api.page.mockResolvedValue(page([]));
  api.subscribe.mockReturnValue(subscribed.promise);
  const { unmount } = renderHook(() => useCommentPages("part", "mod_part", []));
  unmount();
  subscribed.resolve(stop);
  await subscribed.promise;
  expect(stop).toHaveBeenCalledOnce();
});

const replyTo = { commentId: "root", parentId: "root", replyToHandle: "op", excerpt: "原文" };
function replies() {
  const onPublished = vi.fn();
  const hook = renderHook((id: string) => useCommentReply({
    postId: "p", target: "post", comments: [root], loggedOut: false, onPublished,
    user: { id, name: id, handle: id, avatar: { gradient: ["#fff", "#fff"] } },
  }), { initialProps: "a" });
  act(() => hook.result.current.requestComposer(replyTo));
  return { ...hook, onPublished };
}

it("同一回复不能并发发送，切号后旧回执不能更新新账号面板", async () => {
  const pending = deferred<PostComment>();
  api.send.mockReturnValue(pending.promise);
  const { result, rerender, onPublished } = replies();
  let sending!: Promise<string | null>;
  act(() => { sending = result.current.submitReply("回复"); });
  expect(await result.current.submitReply("回复")).toBeTruthy();
  expect(api.send).toHaveBeenCalledOnce();
  rerender("b");
  pending.resolve(child);
  expect(await sending).toContain("账号已切换");
  expect(result.current.replyTarget).toBeNull();
  expect(result.current.composerOpen).toBe(false);
  expect(onPublished).not.toHaveBeenCalled();
});

it("失败保留回复目标，待审回复不进入公开列表", async () => {
  api.send.mockRejectedValueOnce(Error("断网")).mockResolvedValueOnce({ ...child, pendingReview: true });
  const { result, onPublished } = replies();
  await act(async () => { expect(await result.current.submitReply("回复")).toBe("断网"); });
  expect(result.current.replyTarget).toEqual(replyTo);
  expect(result.current.composerOpen).toBe(true);
  await act(async () => { expect(await result.current.submitReply("回复")).toBeNull(); });
  expect(result.current.composerOpen).toBe(false);
  expect(onPublished).not.toHaveBeenCalled();
});
