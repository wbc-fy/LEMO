"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox } from "@/components/ui/States";
import { useAuth } from "@/features/auth/useAuth";
import HomeNoteGrid from "@/features/feed/HomeNoteGrid";
import { overlayAuthors, q, rk, type Row } from "@/lib/api/core";
import { parsePostRows } from "@/lib/api/posts/photos";
import { pb } from "@/lib/pocketbase";
import type { Post } from "@/lib/types";

const PAGE_SIZE = 20;
const AUTHOR_BATCH_SIZE = 80;

interface Cursor {
  time: string;
  id: string;
}

interface FeedPage {
  items: Post[];
  next: Cursor | null;
}

// 这里只读真实的关注关系。高层用户列表包含离线回落，无法区分空列表与查询失败。
async function listFollowingIds(userId: string) {
  const follows = await pb().collection("follows").getFullList<{ targetId: string }>({
    filter: `ownerId=${q(userId)}`,
    fields: "targetId",
    requestKey: rk(),
  });
  return [...new Set(follows.map(({ targetId }) => targetId).filter(Boolean))];
}

async function listFollowingNotes(authorIds: string[], cursor?: Cursor): Promise<FeedPage> {
  const batches = [];
  for (let offset = 0; offset < authorIds.length; offset += AUTHOR_BATCH_SIZE) {
    const ids = authorIds.slice(offset, offset + AUTHOR_BATCH_SIZE);
    const authors = ids.map((id) => `authorId=${q(id)}`).join(" || ");
    const filters = ["status='published'", "isAd!=true", `(${authors})`];
    if (cursor) {
      filters.push(`(time<${q(cursor.time)} || (time=${q(cursor.time)} && id<${q(cursor.id)}))`);
    }
    batches.push(pb().collection("posts").getList<Row & Cursor>(1, PAGE_SIZE + 1, {
      filter: filters.join(" && "),
      sort: "-time,-id",
      skipTotal: true,
      requestKey: rk(),
    }));
  }
  // 用与各批次相同的顺序取全局最新一页，同一时刻的记录以行 id 确定顺序。
  const rows = (await Promise.all(batches)).flatMap(({ items }) => items);
  rows.sort((a, b) => (
    a.time === b.time ? (a.id === b.id ? 0 : a.id < b.id ? 1 : -1) : a.time < b.time ? 1 : -1
  ));
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: await overlayAuthors(parsePostRows(page)),
    next: last && rows.length > PAGE_SIZE ? { time: last.time, id: last.id } : null,
  };
}

interface FollowingData extends FeedPage {
  authorIds: string[];
}

function FollowingNotes({ userId, onDiscover }: { userId: string; onDiscover: () => void }) {
  const [data, setData] = useState<FollowingData | null>(null);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState(false);
  const moreRequest = useRef(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const authorIds = await listFollowingIds(userId);
        if (!active) return;
        const page = await listFollowingNotes(authorIds);
        if (active) setData({ ...page, authorIds });
      } catch {
        if (active) setError(true);
      }
    }
    void load();
    return () => { active = false; };
  }, [userId, retry]);

  async function loadMore() {
    if (!data?.next || moreRequest.current) return;
    moreRequest.current = true;
    setLoadingMore(true);
    setError(false);
    try {
      const page = await listFollowingNotes(data.authorIds, data.next);
      setData({ ...data, next: page.next, items: [...data.items, ...page.items] });
    } catch {
      setError(true);
    } finally {
      moreRequest.current = false;
      setLoadingMore(false);
    }
  }

  if (!data) {
    return error ? (
      <ErrorBox title="关注动态加载失败" onRetry={() => {
        setError(false);
        setRetry((attempt) => attempt + 1);
      }} />
    ) : <HomeNoteGrid />;
  }
  if (!data.items.length && !data.next) {
    return (
      <EmptyState
        text={data.authorIds.length > 0 ? "你关注的作者还没有发布笔记" : "你还没有关注任何作者"}
        action={<Button variant="soft" onClick={onDiscover}>去发现</Button>}
      />
    );
  }

  return (
    <div className="lm-col lm-v3-home-panel-stack">
      <HomeNoteGrid posts={data.items} />
      {error ? <ErrorBox title="加载更多失败" onRetry={() => void loadMore()} /> : null}
      {data.next && !error ? (
        <Button variant="soft" block loading={loadingMore} onClick={() => void loadMore()}>加载更多</Button>
      ) : null}
    </div>
  );
}

export default function FollowingFeed({ onDiscover }: { onDiscover: () => void }) {
  const { user, ready, isRemote, isLoggedIn, refresh } = useAuth();
  if (!ready) return <HomeNoteGrid />;
  if (!isRemote) return <ErrorBox title="关注动态暂时无法加载" onRetry={() => void refresh()} />;
  if (!isLoggedIn) {
    return (
      <EmptyState
        text="登录后查看关注的作者动态"
        action={<Link className="lm-btn lm-btn--primary" href="/login">去登录</Link>}
      />
    );
  }
  if (!user?.id) return <ErrorBox title="暂时无法读取登录状态" onRetry={() => void refresh()} />;

  return <FollowingNotes key={user.id} userId={user.id} onDiscover={onDiscover} />;
}
