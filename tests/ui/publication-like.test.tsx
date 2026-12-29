// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePublicationFavorite, usePublicationLike } from "@/features/edition/PublicationLike";

const ctx = vi.hoisted(() => ({
  likes: true, favorites: true, current: vi.fn(() => true), send: vi.fn(), show: vi.fn(), feedback: vi.fn(),
}));
vi.mock("@/lib/edition/session", () => ({ publicationTransport: () => ctx }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ctx }));
vi.mock("@/lib/experience", () => ({ reactionFeedback: ctx.feedback }));

const id = "pub_" + "f".repeat(32);
const button = document.createElement("button");
afterEach(() => {
  cleanup();
  button.remove();
  vi.resetAllMocks();
  ctx.likes = true;
});

it("旧帖与未授权笔记不显示独立点赞，也不发起查询", () => {
  expect(renderHook(() => usePublicationLike("")).result.current).toBeNull();
  ctx.likes = false;
  expect(renderHook(() => usePublicationLike(id)).result.current).toBeNull();
  expect(ctx.send).not.toHaveBeenCalled();
});

it("连点只切换一次，丢失回执后只重查，不猜测计数或补发写入", async () => {
  document.body.append(button);
  ctx.send.mockResolvedValueOnce({ liked: false, likes: 2 })
    .mockRejectedValueOnce(Error("timeout")).mockResolvedValueOnce({ liked: true, likes: 6 })
    .mockResolvedValueOnce({ liked: false, likes: 4 });
  const { result } = renderHook(() => usePublicationLike(id));
  await waitFor(() => expect(result.current?.loading).toBe(false));
  const click = () => result.current!.activate(button);
  await act(async () => { await Promise.all([click(), click()]); });
  expect(result.current?.state).toBeUndefined();
  await act(click);
  expect(result.current?.state).toEqual({ liked: true, likes: 6 });
  expect(ctx.feedback).not.toHaveBeenCalled();
  await act(click);
  expect(result.current?.state).toEqual({ liked: false, likes: 4 });
  expect(ctx.feedback).toHaveBeenCalledExactlyOnceWith(button, false);
  expect(ctx.send.mock.calls).toEqual([false, true, false, true].map(toggle => ["like", { id, toggle }]));
});

it("收藏在点赞关闭时仍可单独查询，连点不重复切换", async () => {
  document.body.append(button);
  ctx.likes = false;
  ctx.send.mockResolvedValueOnce({ favorited: false, favorites: 2 }).mockResolvedValueOnce({ favorited: true, favorites: 5 });
  const { result } = renderHook(() => usePublicationFavorite(id));
  await waitFor(() => expect(result.current?.loading).toBe(false));
  const click = () => result.current!.activate(button);
  await act(async () => { await Promise.all([click(), click()]); });
  expect(result.current?.state).toEqual({ favorited: true, favorites: 5 });
  expect(ctx.send.mock.calls).toEqual([false, true].map(toggle => ["favorite", { id, toggle }]));
  expect(ctx.feedback).toHaveBeenCalledExactlyOnceWith(button, true);
});

it("切号时丢弃先前账号的迟到结果与提示", async () => {
  document.body.append(button);
  ctx.send.mockResolvedValueOnce({ liked: false, likes: 0 }).mockImplementationOnce(async () => {
    ctx.current.mockReturnValue(false);
    return { liked: true, likes: 1 };
  });
  const { result, rerender } = renderHook(() => usePublicationLike(id));
  await waitFor(() => expect(result.current?.loading).toBe(false));
  await act(() => result.current!.activate(button));
  rerender(); // 真实页面由 PublicationThread 订阅会话版本变化。
  expect(result.current).toBeNull();
  expect(ctx.feedback).not.toHaveBeenCalled();
  expect(ctx.show).not.toHaveBeenCalled();
});
