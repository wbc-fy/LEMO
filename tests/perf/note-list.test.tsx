// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import NoteCard from "@/components/post/NoteCard";
import Cover from "@/components/ui/Cover";
import { INTERACTION_EVENT } from "@/lib/config";
import type { Post } from "@/lib/types";

const store = vi.hoisted(() => ({ liked: [] as string[], count: 0, renders: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => {
    store.renders(href);
    return <a href={href}>{children}</a>;
  },
}));
vi.mock("@/lib/api/interactions", () => ({
  getLikedPostIds: () => store.liked,
  getFavoritedPostIds: () => [],
  getLikeCount: (id: string, fallback: number) => id === "5" ? store.count : fallback,
  POST_LIKE_COUNT_CHANGE: "count",
  applyPostLikeCountChange: vi.fn(),
}));
afterEach(cleanup);

it("列表追加和单帖互动不重绘其它笔记，跨标签计数独立更新", () => {
  const posts = Array.from({ length: 101 }, (_, i) => ({ id: String(i), title: String(i) } as Post));
  const cards = (n: number) => posts.slice(0, n).map(post => <NoteCard key={post.id} post={post} />);
  const view = render(<>{cards(100)}</>);
  store.renders.mockClear();
  view.rerender(<>{cards(101)}</>);
  expect.soft(store.renders.mock.calls.length).toBe(1);
  store.renders.mockClear();
  store.liked = ["5"];
  act(() => { window.dispatchEvent(new Event(INTERACTION_EVENT)); });
  expect.soft(store.renders.mock.calls.length).toBe(1);
  expect(store.renders).toHaveBeenCalledWith("/posts/5");
  store.renders.mockClear();
  store.count = 42;
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "count" })); });
  expect.soft(store.renders.mock.calls.length).toBe(1);
  expect(view.container.querySelector('a[href="/posts/5"] .lm-note__like')?.textContent).toContain("42");
});

it("封面加载失败保留占位，联网重试和换图均恢复", () => {
  const photo = (url: string) => <Cover cover={{ url, gradient: ["#123456", "#654321"], emoji: "⭐" }} />;
  const view = render(photo("/a"));
  fireEvent.error(view.container.querySelector("img")!);
  expect(view.container.querySelector("svg")).toBeTruthy();
  fireEvent(window, new Event("online"));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("/a");
  fireEvent.error(view.container.querySelector("img")!);
  view.rerender(photo("/b"));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("/b");
});
