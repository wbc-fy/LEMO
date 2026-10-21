"use client";

/**
 * 广场流客户端取数器（批次13③，ForumFeedLoader 同款范本照抄结构）——为什么存在：
 * 广场旧路径 getPlazaFeed 一次拉 ≤200 行 featured 帖 + HomeTabs 全量渲染 NoteCard，
 * 是「页面卡顿」的另一半根因（一半是图片原图直出，批次13③ thumbs/压缩/懒加载治）。
 * serverPagedPlaza 开 × 远程 × 非 demoLocal → getPlazaFeedPaged 真分页
 * （「加载更多」续页）；否则 api 层整段回落旧路径（paged=false 全量，本组件无感）。
 *
 * 与 ForumFeedLoader 的差异点（广场特有）：
 * - 渲染形态是瀑布流 NoteCard（WaterfallFeed 包裹），不是单列 PostItem；
 * - 无板块/排序/精华 chip——查询维度只有 keyword（HomeTabs 共享搜索态，防抖 300ms）；
 * - 广告位不在本组件（HomeTabs 持有 ads RSC props + AdCard 固定顶插——广告只随
 *   首屏一次，不随「加载更多」重复）；
 * - 本机发布合并语义同款细节①：localPosts 里 featured 帖前置置顶 + 按 id 去重
 *   （写穿成功后远程行与本地副本同 legacyId，dedupe 保留靠前者 = 旧 HomeTabs 语义）。
 * 错误语义：真分页查询失败 → ErrorBox + 重试（诚实展示，不静默空列表）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { IconSearch } from "@/components/ui/Icons";
import NoteCard from "@/components/post/NoteCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import { filterByKeyword, getPlazaFeedPaged, type PlazaPage } from "@/lib/api";
import type { Post } from "@/lib/types";

interface PlazaFeedLoaderProps {
  /** RSC 首屏（getPlazaFeedPaged 第 1 页 × 无关键词结果；page.tsx plazaFirstScreen） */
  initial: PlazaPage;
  /** 搜索关键词（HomeTabs 三面板共享状态；本组件内防抖消费） */
  keyword: string;
  /** 本机发布的帖子（HomeTabs 挂载后读 localStorage 传入；SSR 首帧空数组水合安全） */
  localPosts: Post[];
}

/** 按 id 去重（保留靠前者；ForumFeedLoader 同款三行——mergeById 是 api 包内工具不泄入公开面） */
function dedupeById(posts: Post[]): Post[] {
  const seen = new Set<string>();
  return posts.filter((p) => {
    if (!p?.id || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}

/** 错误 → 用户可读文案（ForumFeedLoader toErrText 同款） */
function toErrText(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  return msg || "网络错误，请重试";
}

export default function PlazaFeedLoader({ initial, keyword, localPosts }: PlazaFeedLoaderProps) {
  /* data=null：查询切换中（骨架屏）；error 非空：当前查询失败（ErrorBox+重试） */
  const [data, setData] = useState<PlazaPage | null>(initial);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  /* 关键词防抖（300ms）：击键收敛后才触发服务端过滤查询 */
  const [debouncedKw, setDebouncedKw] = useState(keyword);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedKw(keyword), 300);
    return () => clearTimeout(t);
  }, [keyword]);

  const kwKey = debouncedKw.trim();

  /* 查询变化 → 重拉第 1 页；首跑无关键词直接消费 RSC 首屏（零重复请求，seeded ref 判定） */
  const seeded = useRef(false);
  const reload = useCallback(async (kw: string) => {
    setError("");
    setData(null); // 切换期骨架屏（旧条目短暂残留比空窗更误导）
    try {
      setData(await getPlazaFeedPaged({ keyword: kw, page: 1 }));
    } catch (err) {
      setError(toErrText(err)); // data 保持 null → ErrorBox + 重试
    }
  }, []);
  useEffect(() => {
    if (!seeded.current) {
      seeded.current = true;
      if (!kwKey) return; // 首屏即无关键词查询：消费 initial
    }
    void reload(kwKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- kwKey 防抖后才是查询键
  }, [kwKey]);

  /* 加载更多（真分页续页；按 id 去重后追加） */
  const loadMore = useCallback(async () => {
    if (!data || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const next = await getPlazaFeedPaged({ keyword: kwKey, page: data.page + 1 });
      setData({ ...next, items: dedupeById([...data.items, ...next.items]) });
    } catch (err) {
      setError(toErrText(err));
    } finally {
      setLoadingMore(false);
    }
  }, [data, loadingMore, kwKey]);

  /* 本机发布（featured）置顶合并 + 关键词过滤（回落路径 api 层已滤，本机帖在此滤） */
  const items = useMemo<Post[]>(() => {
    const base = data?.items ?? [];
    const mine = filterByKeyword(
      localPosts.filter((p) => p.featured),
      debouncedKw
    );
    return dedupeById([...mine, ...base]);
  }, [data, localPosts, debouncedKw]);

  /* data=null 仅出现在 reload 进行中/失败后（首屏恒有 initial） */
  if (data === null) {
    return error ? (
      <ErrorBox title="笔记加载失败" desc={error} onRetry={() => void reload(kwKey)} />
    ) : (
      <SkeletonRows count={6} />
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<IconSearch size={40} strokeWidth={1.5} />}
        text={kwKey ? "没有找到相关内容，换个关键词试试" : "广场还没有精选内容"}
      />
    );
  }

  const hasMore = Boolean(data.paged) && items.length < data.totalItems;
  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <WaterfallFeed>
        {items.map((post) => (
          <NoteCard key={post.id} post={post} />
        ))}
      </WaterfallFeed>

      {/* 续页脚部：失败重试 / 加载更多 / 已全部加载（回落路径 paged=false 三者皆不渲染） */}
      {error ? (
        <ErrorBox title="加载更多失败" desc={error} onRetry={() => void loadMore()} />
      ) : hasMore ? (
        <Button variant="soft" block loading={loadingMore} onClick={() => void loadMore()}>
          加载更多（已显示 {items.length} / {data.totalItems} 条）
        </Button>
      ) : data.paged && data.totalPages > 1 ? (
        <p className="lm-meta" style={{ margin: 0, textAlign: "center" }}>
          已全部加载（共 {data.totalItems} 条）
        </p>
      ) : null}
    </div>
  );
}
