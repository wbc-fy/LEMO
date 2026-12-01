"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox } from "@/components/ui/States";
import { IconSearch } from "@/components/ui/Icons";
import HomeNoteGrid from "@/features/feed/HomeNoteGrid";
import { filterByKeyword, getPlazaFeedPaged, matchCategory, type PlazaPage } from "@/lib/api";
import { featureFlags } from "@/lib/config";
import type { Post } from "@/lib/types";

interface PlazaFeedLoaderProps {
  initial: PlazaPage;
  keyword: string;
  category: string;
  localPosts: Post[];
}

function dedupeById(posts: Post[]): Post[] {
  const seen = new Set<string>();
  return posts.filter((post) => {
    if (!post?.id || seen.has(post.id)) return false;
    seen.add(post.id);
    return true;
  });
}

interface FeedState {
  category: string;
  keyword: string;
  data: PlazaPage | null;
  error: string;
  loadingMore: boolean;
}

function requestError(error: unknown) {
  return error instanceof Error && error.message ? error.message : "网络错误，请重试";
}

export default function PlazaFeedLoader({ initial, keyword, category, localPosts }: PlazaFeedLoaderProps) {
  const [debouncedKeyword, setDebouncedKeyword] = useState(keyword);
  const [retry, setRetry] = useState(0);
  const canReuseInitial = useRef(true);
  const [state, setState] = useState<FeedState>({
    category: "", keyword: "", data: initial, error: "", loadingMore: false,
  });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedKeyword(keyword), 300);
    return () => clearTimeout(timer);
  }, [keyword]);

  const query = debouncedKeyword.trim();
  useEffect(() => {
    let active = true;
    if (!query && !category && initial.paged && canReuseInitial.current && !retry) {
      setState({ category, keyword: query, data: initial, error: "", loadingMore: false });
      return;
    }

    canReuseInitial.current = false;
    setState({ category, keyword: query, data: null, error: "", loadingMore: false });
    void getPlazaFeedPaged({ keyword: query, category, page: 1 }).then(
      (data) => {
        if (active) setState({ category, keyword: query, data, error: "", loadingMore: false });
      },
      (error: unknown) => {
        if (active) setState({ category, keyword: query, data: null, error: requestError(error), loadingMore: false });
      },
    );
    return () => { active = false; };
  }, [initial, query, category, retry]);

  const current = state.keyword === query && state.category === category ? state : null;
  const data = current?.data;
  async function loadMore() {
    if (!current?.data || current.loadingMore) return;
    const previous = current.data;
    const loading = { ...current, loadingMore: true, error: "" };
    setState(loading);
    try {
      const next = await getPlazaFeedPaged({ keyword: query, category, page: previous.page + 1 });
      setState((latest) => latest === loading ? {
        ...loading,
        data: { ...next, items: dedupeById([...previous.items, ...next.items]) },
        loadingMore: false,
      } : latest);
    } catch (error) {
      setState((latest) => latest === loading ? { ...loading, loadingMore: false, error: requestError(error) } : latest);
    }
  }

  if (!current || !data) {
    return current?.error ? (
      <ErrorBox title="笔记加载失败" desc={current.error} onRetry={() => setRetry((attempt) => attempt + 1)} />
    ) : <HomeNoteGrid />;
  }

  // 本机已发布的精选副本置顶，已写穿的同一笔记按 id 去重。
  const mine = filterByKeyword(localPosts.filter((post) => post.featured && matchCategory(post, category)), query);
  const items = dedupeById([...mine, ...data.items]);
  const hasMore = data.paged && data.page < data.totalPages;
  if (!items.length && !hasMore) {
    return (
      <EmptyState
        icon={<IconSearch size={40} strokeWidth={1.5} />}
        text={query
          ? "没有找到相关内容，换个关键词试试"
          : category ? `「${category}」下还没有精选笔记，可切回推荐查看其他内容` : "还没有推荐笔记"}
        action={featureFlags.modPartsIndex && !query && !category
          ? <Link href="/mod-parts" className="lm-btn lm-btn--secondary">浏览改件</Link> : undefined}
      />
    );
  }

  return (
    <div className="lm-col lm-v3-home-panel-stack">
      <HomeNoteGrid posts={items} />
      {current.error ? (
        <ErrorBox title="加载更多失败" desc={current.error} onRetry={() => void loadMore()} />
      ) : hasMore ? (
        <Button variant="soft" block loading={current.loadingMore} onClick={() => void loadMore()}>
          加载更多
        </Button>
      ) : null}
    </div>
  );
}
