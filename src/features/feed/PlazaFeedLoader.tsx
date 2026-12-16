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
 * - 无板块/排序/精华 chip——查询维度只有 keyword + category（分类是渠道条全局筛选，
 *   HomeTabs 共享态，防抖只对 keyword 生效：分类是点选不是击键，无需收敛）；
 * - 广告位不在本组件（HomeTabs 持有 ads RSC props + AdCard 固定顶插——广告只随
 *   首屏一次，不随「加载更多」重复）；
 * - 本机发布合并语义同款细节①：localPosts 里 featured 帖前置置顶 + 按 id 去重
 *   （写穿成功后远程行与本地副本同 legacyId，dedupe 保留靠前者 = 旧 HomeTabs 语义）。
 * 错误语义：真分页查询失败 → ErrorBox + 重试（诚实展示，不静默空列表）。
 */
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { IconMore } from "@/components/ui/Icons";
import { useFeedback } from "./useFeedback";
import { feedbackChange } from "./feedback";
import { arrangeFeed, defaultTaste, type FeedTaste } from "./recommend";
import { useToast } from "@/components/ui/Toast";
import { conserveData, preferences } from "@/lib/experience";
import { apiConfig } from "@/lib/config";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox, SkeletonCard } from "@/components/ui/States";
import { IconSearch } from "@/components/ui/Icons";
import CommunityPicks from "@/components/post/CommunityPicks";
import NoteCard from "@/components/post/NoteCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import { filterByKeyword, getPlazaFeedPaged, matchCategory, type PlazaPage } from "@/lib/api/posts/queries";
import type { Post } from "@/lib/types";

const FeedbackSheet = dynamic(() => import("./FeedbackSheet"), { ssr: false });

interface PlazaFeedLoaderProps {
  taste?: FeedTaste;
  onTaste?: (taste: FeedTaste) => void;
  hideAds?: boolean;
  /** RSC 首屏（getPlazaFeedPaged 第 1 页 × 无关键词 × 不筛分类结果；page.tsx plazaFirstScreen） */
  initial: PlazaPage;
  /** 搜索关键词（HomeTabs 三面板共享状态；本组件内防抖消费） */
  keyword: string;
  /** 分类筛选（HomeTabs 渠道条「分类」；config.postCategories 的 key，"" = 全部不筛。
   *  广场本就先被 featured=true 收窄，再叠分类极易空 → 空态文案点明"精选"这一层） */
  category?: string;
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

export default function PlazaFeedLoader({ initial, keyword, category = "", hideAds, localPosts, taste = defaultTaste, onTaste }: PlazaFeedLoaderProps) {
  /* data=null：查询切换中（骨架屏）；error 非空：当前查询失败（ErrorBox+重试） */
  const [data, setData] = useState<(PlazaPage & { batches?: Post[][] }) | null>(initial);
  const [target, setTarget] = useState<Post>();
  const { data: feedback, save, undo } = useFeedback();
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  /* 关键词防抖（300ms）：击键收敛后才触发服务端过滤查询 */
  const [debouncedKw, setDebouncedKw] = useState(keyword);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedKw(keyword), 300);
    return () => clearTimeout(t);
  }, [keyword]);

  const kwKey = debouncedKw.trim();
  /* 查询键 = 关键词 | 分类（ForumFeedLoader queryKey 同款思路，广场只有这两维） */
  const queryKey = `${kwKey}|${category}`;
  const query = useMemo(() => ({ keyword: debouncedKw, category }), [debouncedKw, category]);

  /* 查询变化 → 重拉第 1 页；首跑是默认查询（无关键词 × 不筛分类）直接消费 RSC 首屏 */
  const seeded = useRef(false);
  const generation = useRef(0);
  const toast = useToast();
  const reload = useCallback(async (q: { keyword: string; category: string }) => {
    const request = ++generation.current;
    setLoadingMore(false);
    setRefreshing(false);
    setError("");
    setData(null); // 切换期骨架屏（旧条目短暂残留比空窗更误导）
    try {
      const first = await getPlazaFeedPaged({ ...q, page: 1 });
      if (generation.current === request) setData(first);
    } catch (err) {
      if (generation.current === request) setError(toErrText(err)); // data 保持 null → ErrorBox + 重试
    }
  }, []);
  useEffect(() => {
    if (!seeded.current) {
      seeded.current = true;
      if (!kwKey && !category) return; // 首屏即默认查询：消费 initial
    }
    void reload(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey 与 query 同源（防抖后二元组），只按 key 触发
  }, [queryKey]);

  useEffect(() => {
    const refresh = async () => {
      if (!data || loadingMore || refreshing || !document.getElementById("lm-panel-plaza")?.getClientRects().length) return;
      if (!navigator.onLine) return toast.show("离线中，已保留当前列表", "info");
      const request = ++generation.current;
      setRefreshing(true);
      try {
        const first = await getPlazaFeedPaged({ ...query, page: 1 });
        if (generation.current !== request) return;
        if (!first.remote && apiConfig.backend !== "mock") throw new Error();
        setData(first);
        setError("");
        toast.show("已刷新", "success");
      } catch {
        if (generation.current === request) toast.show("刷新失败，已保留当前列表", "error");
      } finally {
        if (generation.current === request) setRefreshing(false);
      }
    };
    window.addEventListener("lemo:pull-refresh", refresh);
    return () => window.removeEventListener("lemo:pull-refresh", refresh);
  }, [data, loadingMore, refreshing, query, toast]);

  /* 加载更多（真分页续页；按 id 去重后追加） */
  const loadMore = useCallback(async () => {
    if (!data || loadingMore || refreshing) return;
    const request = ++generation.current;
    setLoadingMore(true);
    setError("");
    try {
      const next = await getPlazaFeedPaged({ ...query, page: data.page + 1 });
      if (generation.current !== request) return;
      setData({ ...next, batches: [...(data.batches ?? [data.items]), next.items], items: dedupeById([...data.items, ...next.items]) });
    } catch (err) {
      if (generation.current === request) setError(toErrText(err));
    } finally {
      if (generation.current === request) setLoadingMore(false);
    }
  }, [data, loadingMore, refreshing, query]);

  /* 本机发布（featured）置顶合并 + 关键词/分类过滤（回落路径 api 层已滤远程行，
     本机副本不经 PB，必须在此过一遍 matchCategory 才是同一个集合） */
  const items = useMemo<Post[]>(() => {
    const base = data?.items ?? [];
    const mine = filterByKeyword(
      localPosts.filter((p) => p.featured && matchCategory(p, category)),
      debouncedKw
    );
    return arrangeFeed(mine, data?.batches ?? [base], taste, !!hideAds, feedback);
  }, [data, localPosts, debouncedKw, category, hideAds, taste, feedback]);
  const topics = useMemo(() => Array.from(new Set(
    (data?.items ?? []).filter(post => !post.isAd).flatMap(post => post.tags ?? []).filter(Boolean)
  )).slice(0, 30), [data]);

  useEffect(() => {
    if (!refreshing) return;
    const timer = window.setTimeout(() => toast.show("正在刷新笔记…", "info"), 800);
    return () => window.clearTimeout(timer);
  }, [refreshing, toast]);

  // 每次抵达页尾只自动翻一页。短列表、弱网、错误或不支持观察器时仍可手动继续。
  const footer = useRef<HTMLDivElement>(null);
  const lastAuto = useRef<{ query: string; y: number } | null>(null);
  const hasMore = !!data?.paged && data.page < data.totalPages;
  useEffect(() => {
    const node = footer.current;
    if (!node || !hasMore || loadingMore || refreshing || error || keyword !== debouncedKw ||
        typeof IntersectionObserver === "undefined") return;
    let disposed = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (disposed || !entry?.isIntersecting || !node.getClientRects().length || window.scrollY < 1 ||
          document.hidden || conserveData() || !preferences().continuous) return;
      // 过滤推广后可能整页没有可见作品，避免观察器在同一位置连续请求。
      if (lastAuto.current?.query === queryKey && lastAuto.current.y === window.scrollY) return;
      lastAuto.current = { query: queryKey, y: window.scrollY };
      disposed = true;
      observer.disconnect();
      void loadMore();
    }, { rootMargin: "0px 0px 240px" });
    observer.observe(node);
    return () => { disposed = true; observer.disconnect(); };
  }, [hasMore, loadMore, loadingMore, refreshing, error, keyword, debouncedKw, queryKey]);

  /* data=null 仅出现在 reload 进行中/失败后（首屏恒有 initial） */
  if (data === null) {
    return error ? (
      <ErrorBox title="笔记加载失败" desc={error} onRetry={() => void reload(query)} />
    ) : (
      <WaterfallFeed>{Array.from({ length: 6 }, (_, i) => <SkeletonCard key={i} />)}</WaterfallFeed>
    );
  }
  const picks = !keyword.trim() && !category ? <CommunityPicks section="learn" /> : null;
  const adjusted = taste.mode === "推荐" && (feedback.hidden.length > 0 || feedback.muted.length > 0);
  const card = (post: Post, i: number) => <div className="lm-recommended" key={post.id}>
    <NoteCard post={post} eager={i < 2} />
    {taste.mode === "推荐" && <button className="lm-recommended__more" aria-label={"调整推荐 " + post.title}
      onClick={() => setTarget(post)}><IconMore size={17} /></button>}
  </div>;
  if (items.length === 0 && !hasMore && !error && !adjusted) {
    if (hideAds && data.items.length) return <EmptyState text="本页推广已隐藏，可在设置中调整浏览偏好" />;
    if (picks && !kwKey) return <WaterfallFeed>{picks}</WaterfallFeed>;
    return (
      <EmptyState
        icon={<IconSearch size={40} strokeWidth={1.5} />}
        text={
          kwKey
            ? "没有找到相关内容，换个关键词试试"
            : category
              ? /* 广场先被 featured 收窄再叠分类，空是常态而非故障——文案必须点明"精选" */
                `「${category}」分类下还没有精选笔记，切回「全部」可看全部内容`
              : "广场还没有精选内容"
        }
      />
    );
  }

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      {target && <FeedbackSheet post={target} feedback={feedback} tag={taste.tag} close={() => setTarget(undefined)}
        choose={(field, value) => {
          save(feedbackChange(feedback, field, value));
          setTarget(undefined);
        }} />}
      {onTaste && (items.length > 0 || adjusted) && <div className="lm-flow-tools">
        <div className="lm-flow-row" role="group" aria-label="发现排序">
          {(["推荐", "最新", "讨论"] as const).map(mode =>
            <button key={mode} aria-pressed={taste.mode === mode} onClick={() => onTaste({ ...taste, mode })}>{mode}</button>)}
          {taste.mode === "推荐" && (topics.length > 0 || taste.tag) && (
            <ChoiceMenu label="优先推荐话题" value={taste.tag} onChange={tag => onTaste({ ...taste, tag })}
              options={[{ value: "", label: "全部话题" }, ...Array.from(new Set([taste.tag, ...topics])).filter(Boolean)
                .map(tag => ({ value: tag, label: "优先 #" + tag }))]} />
          )}
        </div>
        {undo && <div className="lm-flow-row"><button onClick={undo}>撤销上次调整</button></div>}
        {!items.length && <p className="lm-meta">当前推荐没有可见作品，可切换到最新或在设置中重置偏好。</p>}
        <p className="lm-meta" role="status">{taste.mode === "推荐" ?
          "每页综合新鲜度、互动和话题偏好，尽量错开同一作者" :
          taste.mode === "最新" ? "按发布时间浏览，本机投稿优先" : "每页优先展示评论多的作品"}</p>
      </div>}
      <WaterfallFeed>
        {items.slice(0,4).map(card)}
        {picks}
        {items.slice(4).map((post, index) => card(post, index + 4))}
      </WaterfallFeed>

      {/* 续页脚部：失败重试 / 加载更多 / 已全部加载（回落路径 paged=false 三者皆不渲染） */}
      {error ? (
        <ErrorBox title="加载更多失败" desc={error} onRetry={() => void loadMore()} />
      ) : hasMore ? (
        <div ref={footer} aria-busy={loadingMore}>
          <Button variant="soft" block loading={loadingMore} onClick={() => void loadMore()}>
            加载更多（第 {data.page} / {data.totalPages} 页）
          </Button>
        </div>
      ) : data.paged && data.totalPages > 1 ? (
        <p className="lm-meta" style={{ margin: 0, textAlign: "center" }}>
          已全部加载（共 {data.totalItems} 条）
        </p>
      ) : null}
    </div>
  );
}
