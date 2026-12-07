"use client";

/**
 * 论坛流客户端取数器（批次11⑥，照 NotificationsLoader/CabinetLoader 先例）——为什么存在：
 * 批次11 起论坛列表走服务端真分页（getPostsPaged：板块/排序/关键词全在 PB 侧
 * filter/sort，「加载更多」page+1 续页，200 条上限不再是天花板）。RSC props 只供
 * 首屏（全部板块 × 最新回复 × 无关键词 × 第 1 页）；chip 切换与续页走客户端查询，
 * 首页三面板保持挂载结构（display:none）不动。
 *
 * 计划五细节落点（①②③在 api/posts.ts getPostsPaged，④⑤在此与 config）：
 *   ① localPosts 本机置顶语义只合并第一页——续页累计列表仍前置本机帖并按 id 去重
 *     （写穿成功后远程行与本地副本同 legacyId，dedupe 保留靠前者 = 旧 HomeTabs 语义）；
 *   ③ RSC 首屏与客户端续页按 id 去重（首屏命中默认查询时直接消费 initial 零请求，
 *     seeded ref 判定；切走再切回 = 正常重拉）；
 *   ④ 离线/demoLocal 整段退回旧路径：getPostsPaged 返回 paged=false 全量列表，
 *     本组件合并本机帖后客户端重排（sortPosts），「加载更多」不渲染；
 *   ⑤ config.featureFlags.serverPagedForum=false 一键回旧路径（api 层判定，此处无感）。
 *
 * 关键词防抖 300ms：SearchInput 无内建防抖（每击键 onChange），服务端过滤路径
 * 必须收敛请求频率；防抖值变化才触发重拉（回落路径同样受益，少跑全量过滤）。
 * 错误语义：真分页查询失败 → ErrorBox + 重试（诚实展示，不静默空列表假装「没帖子」）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { IconComment } from "@/components/ui/Icons";
import PostItem from "@/features/feed/PostItem";
import { filterByKeyword, getPostsPaged, matchCategory, sortPosts, type PostsPage } from "@/lib/api/posts/queries";
import { postSorts } from "@/lib/config";
import type { Post } from "@/lib/types";

interface ForumFeedLoaderProps {
  /** 首屏数据（可选；2026-12-07 起首页不再在 RSC 里取论坛数据——本组件首次挂载时
   *  自行拉第 1 页。保留 initial 供其他调用方/RSC 复用，缺省时挂载即加载骨架屏）。 */
  initial?: PostsPage;
  /** 板块筛选（"全部" 或 config.forumBoards 之一；HomeTabs chip 状态） */
  board: string;
  /** 排序方式（config.postSorts key；HomeTabs chip 状态） */
  sort: string;
  /** 只看精华（HomeTabs「精华」toggle chip；服务端 essence=true filter / 回落客户端过滤） */
  essenceOnly?: boolean;
  /** 分类筛选（HomeTabs 渠道条「分类」；config.postCategories 的 key，"" = 全部不筛。
   *  服务端走 tags 精确匹配 filter，回落路径与本机副本走 matchCategory 同语义） */
  category?: string;
  /** 搜索关键词（三面板共享的 HomeTabs 状态；本组件内防抖消费） */
  keyword: string;
  /** 本机发布的帖子（HomeTabs 挂载后读 localStorage 传入；SSR 首帧空数组水合安全） */
  localPosts: Post[];
}

/** 首屏 RSC 结果对应的查询键（命中 = 免重复请求直接消费 initial）。
 *  五段 = board|sort|keyword|essence|category，默认查询（全部板块 × 最新回复 ×
 *  无关键词 × 不看精华 × 不筛分类）即尾部三个空段——**段数改动必须同步这里的竖线数**，
 *  否则首屏命中判定永久失效（症状：进首页多发一次与 RSC 首屏完全相同的请求）。 */
const INITIAL_KEY = `全部|${postSorts[0].key}|||`;

/** 按 id 去重（保留靠前者；mergeById 是 api 包内工具不泄入公开面，此处同款三行） */
function dedupeById(posts: Post[]): Post[] {
  const seen = new Set<string>();
  return posts.filter((p) => {
    if (!p?.id || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}

/** 错误 → 用户可读文案（管理面板 errText 同款语义，C 端不泄露技术细节） */
function toErrText(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  return msg || "网络错误，请重试";
}

export default function ForumFeedLoader({ initial, board, sort, essenceOnly = false, category = "", keyword, localPosts }: ForumFeedLoaderProps) {
  /* data=null：切换查询中/首次加载中（骨架屏）；error 非空：当前查询失败（ErrorBox+重试） */
  const [data, setData] = useState<PostsPage | null>(initial ?? null);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  /* 关键词防抖（300ms）：击键收敛后才触发服务端过滤查询 */
  const [debouncedKw, setDebouncedKw] = useState(keyword);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedKw(keyword), 300);
    return () => clearTimeout(t);
  }, [keyword]);

  const queryKey = `${board}|${sort}|${debouncedKw.trim()}|${essenceOnly ? "e" : ""}|${category}`;
  const query = useMemo(
    () => ({ board, sort, essenceOnly, category, keyword: debouncedKw }),
    [board, sort, essenceOnly, category, debouncedKw]
  );

  /* 首跑：有 RSC 首屏且命中默认查询 → 零请求；否则（无 initial 的按需挂载，
     或首个查询不是默认查询）挂载即拉第 1 页。 */
  const seeded = useRef(false);
  const reload = useCallback(
    async (q: { board: string; sort: string; essenceOnly: boolean; category: string; keyword: string }) => {
      setError("");
      setData(null); // 切换期骨架屏（旧板块条目短暂残留比空窗更误导）
      try {
        setData(await getPostsPaged({ ...q, page: 1 }));
      } catch (err) {
        setError(toErrText(err)); // data 保持 null → ErrorBox + 重试
      }
    },
    []
  );
  useEffect(() => {
    if (!seeded.current) {
      seeded.current = true;
      if (initial && queryKey === INITIAL_KEY) return; // 首屏即默认查询：消费 initial
    }
    void reload(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey 与 query 同源（防抖后三元组），只按 key 触发
  }, [queryKey]);

  /* 加载更多（真分页续页；按 id 去重后追加——细节③） */
  const loadMore = useCallback(async () => {
    if (!data || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const next = await getPostsPaged({ ...query, page: data.page + 1 });
      setData({ ...next, items: dedupeById([...data.items, ...next.items]) });
    } catch (err) {
      setError(toErrText(err));
    } finally {
      setLoadingMore(false);
    }
  }, [data, loadingMore, query]);

  /* 本机发布的论坛帖（!featured）：板块/分类/关键词过滤后合并——细节①
     回落路径（paged=false）：合并后整段客户端重排（旧 HomeTabs useMemo 同款语义）；
     真分页路径：前置置顶 + 按 id 去重（服务端排序不被打乱，本机新帖恒可见）。
     本机副本必须在这里过一遍 matchCategory：服务端只管远程行，副本不经 PB。 */
  const items = useMemo<Post[]>(() => {
    const base = data?.items ?? [];
    const mine = filterByKeyword(
      localPosts.filter(
        (p) =>
          !p.featured &&
          (!board || board === "全部" || p.board === board) &&
          matchCategory(p, category) &&
          (!essenceOnly || p.essence) // 精华区本机帖同样过滤（未加精 = 不进精华区）
      ),
      debouncedKw
    );
    const merged = dedupeById([...mine, ...base]);
    return data?.paged ? merged : sortPosts(merged, sort);
  }, [data, localPosts, board, debouncedKw, sort, essenceOnly, category]);

  /* data=null 仅出现在 reload 进行中/失败后（首屏恒有 initial）：
     失败 → ErrorBox（不能被骨架屏吞掉错误态）；进行中 → 骨架屏 */
  if (data === null) {
    return error ? (
      <ErrorBox title="帖子加载失败" desc={error} onRetry={() => void reload(query)} />
    ) : (
      <SkeletonRows count={5} />
    );
  }
  if (items.length === 0) {
    return debouncedKw.trim() ? (
      <EmptyState icon={<IconComment size={40} strokeWidth={1.5} />} text="没有找到相关帖子，换个关键词试试" />
    ) : category ? (
      /* 分类空态要点明"是这一类没有"，否则看着像筛选坏了；顺带告诉作者怎么让帖子进来 */
      <EmptyState
        icon={<IconComment size={40} strokeWidth={1.5} />}
        text={`「${category}」分类下还没有帖子——发帖时选上这个分类标签就会出现`}
      />
    ) : essenceOnly ? (
      <EmptyState icon={<IconComment size={40} strokeWidth={1.5} />} text="还没有精华帖" />
    ) : (
      <EmptyState icon={<IconComment size={40} strokeWidth={1.5} />} text="该板块还没有帖子，来发布第一帖吧" />
    );
  }

  const hasMore = Boolean(data.paged) && items.length < data.totalItems;
  return (
    <div className="lm-col" style={{ gap: 12 }}>
      {items.map((post) => (
        <PostItem key={post.id} post={post} />
      ))}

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
