"use client";

import { useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { getAuthorPage, hasMorePosts, type AuthorList, type AuthorPage } from "@/lib/api/posts/authorStats";
import type { Post } from "@/lib/types";

// 状态留在标签栏，切换面板后继续从上次读到的位置加载。首次读取失败时允许重试第一页。
export function useAuthorFeed(author: string | undefined, kind: AuthorList, posts: Post[], total?: number | null) {
  const [page, setPage] = useState<AuthorPage | null>(null);
  const [failed, setFailed] = useState(total === null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const current = page ?? { items: posts, total: total ?? posts.length, page: total === null ? 0 : 1 };
  async function more() {
    if (!author || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const next = await getAuthorPage(author, kind, current.page + 1);
      const seen = new Set(current.items.map((item) => item.id));
      setPage({ ...next, items: [...current.items, ...next.items.filter((item) => !seen.has(item.id))] });
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const action = author && (failed || hasMorePosts(current.page, current.total)) ? (
    <Button variant="soft" loading={busy} onClick={() => void more()}>
      {failed ? "加载失败，点击重试" : "加载更多"}
    </Button>
  ) : null;
  return { items: current.items, count: current.page ? current.total : "—", action };
}
