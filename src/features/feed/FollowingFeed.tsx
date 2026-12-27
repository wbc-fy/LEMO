"use client";

import { listFollowingIds } from "@/lib/api/discoveryFollows";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox } from "@/components/ui/States";
import { useAuth } from "@/features/auth/useAuth";
import HomeNoteGrid from "@/features/feed/HomeNoteGrid";
import { listFollowingNotes, type FeedPage, type FollowingFilters } from "@/lib/api/posts/following";

interface FollowingData extends FeedPage {
  authorIds: string[];
}

function FollowingNotes({
  userId, keyword, category, onDiscover,
}: FollowingFilters & { userId: string; onDiscover: () => void }) {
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
        const page = await listFollowingNotes(authorIds, { keyword, category });
        if (active) setData({ ...page, authorIds });
      } catch {
        if (active) setError(true);
      }
    }
    void load();
    return () => { active = false; };
  }, [userId, keyword, category, retry]);

  async function loadMore() {
    if (!data?.next || moreRequest.current) return;
    moreRequest.current = true;
    setLoadingMore(true);
    setError(false);
    try {
      const page = await listFollowingNotes(data.authorIds, { keyword, category }, data.next);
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
        text={!data.authorIds.length
          ? "你还没有关注任何作者"
          : keyword || category ? "没有符合筛选条件的关注动态" : "你关注的作者还没有发布笔记"}
        action={<Button variant="soft" onClick={onDiscover}>去发现</Button>}
      />
    );
  }

  return (
    <div className="lm-col">
      <HomeNoteGrid posts={data.items} />
      {error ? <ErrorBox title="加载更多失败" onRetry={() => void loadMore()} /> : null}
      {data.next && !error ? (
        <Button variant="soft" block loading={loadingMore} onClick={() => void loadMore()}>加载更多</Button>
      ) : null}
    </div>
  );
}

export default function FollowingFeed({
  keyword, category, onDiscover,
}: FollowingFilters & { onDiscover: () => void }) {
  const { user, ready, isRemote, isLoggedIn, refresh } = useAuth();
  const [debouncedKeyword, setDebouncedKeyword] = useState(keyword);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedKeyword(keyword.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [keyword]);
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

  return (
    <FollowingNotes
      key={JSON.stringify([user.id, debouncedKeyword, category])}
      userId={user.id}
      keyword={debouncedKeyword}
      category={category}
      onDiscover={onDiscover}
    />
  );
}

