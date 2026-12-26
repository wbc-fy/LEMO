// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Post } from "@/lib/types";
import { useAuthorFeed } from "@/features/profile/AuthorFeed";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/posts/authorStats", () => ({
  getAuthorPage: read, hasMorePosts: (page: number, total: number) => 24 * page < total,
}));

const notes = Array.from({ length: 24 }, (_, id) => ({ id: String(id) })) as Post[];
function Feed({ failed = false }) {
  const feed = useAuthorFeed("alice", "notes", failed ? [] : notes, failed ? null : 25);
  return <div>{feed.items.map(post => <span key={post.id}>{post.id}</span>)}{feed.action}</div>;
}
afterEach(() => { cleanup(); read.mockReset(); });

it("第二页失败可以重试，保留原卡片，移位的记录只展示一次", async () => {
  read.mockRejectedValueOnce(Error("网络错误")).mockResolvedValueOnce({
    items: [notes[23], { id: "24" }], page: 2, total: 25,
  });
  render(<Feed />);
  fireEvent.click(screen.getByText("加载更多"));
  fireEvent.click(await screen.findByText("加载失败，点击重试"));
  expect(await screen.findByText("24")).toBeTruthy();
  expect(screen.getAllByText("23")).toHaveLength(1);
  expect(read.mock.calls).toEqual([["alice", "notes", 2], ["alice", "notes", 2]]);
  await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
});

it("首屏失败时从第一页重试，避免空态和重复请求", async () => {
  read.mockResolvedValueOnce({ items: [{ id: "首条" }], page: 1, total: 1 });
  render(<Feed failed />);
  const retry = screen.getByText("加载失败，点击重试");
  fireEvent.click(retry);
  fireEvent.click(retry);
  expect(await screen.findByText("首条")).toBeTruthy();
  expect(read.mock.calls).toEqual([["alice", "notes", 1]]);
});
