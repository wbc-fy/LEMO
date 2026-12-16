"use client";

/**
 * 首页四频道：发现 / 关注 / 资讯 / 官方。
 * - 标签位置固定，各频道保留自己的筛选、列表和阅读位置。
 * - **非首屏频道按需挂载**（2026-12-07 首屏性能批）：关注/资讯/官方在第一次点开
 *   该标签后才动态 import 并挂载；之后一直保留（display:none），状态与滚动位置不丢。
 * - 论坛流不插商业广告（数据层已过滤，渲染层不再插入广告位）；
 * - 广场商业位必须标"广告"（AdCard / NoteCard 内置标识）。
 * 结构（向小红书看齐）：白色吸顶渠道条（居中标签 + 搜索胶囊）独立于内容区，
 * 内容区走 .lm-page 限宽容器；发现流为多列瀑布流笔记卡（NoteCard + WaterfallFeed），
 * 宽屏靠增加列数自然铺满，不再使用侧边栏。
 * 分类筛选按频道保留；官方面板列的是组织，没有标签筛选。分类维度复用
 * posts.tags json 列（config.postCategories 是标签别名白名单），不新增字段。
 * 本机发布的笔记（/publish，localStorage）挂载后合并进对应流置顶展示；合并前先与服务器
 * 对账，剔除已查无行的副本（管理员删帖是服务器硬删、碰不到本机副本，不对账则首页
 * 永远残留一张点进去 404 的卡）。
 */
import Link from "next/link";
import dynamic from "next/dynamic";
import { defaultTaste } from "./recommend";
import { previousHome, rememberHome, resumeScroll } from "./homeReturn";
import { preferences, watchPreferences } from "@/lib/experience";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import ChipRow from "@/components/ui/Chips";
import SearchInput from "@/components/ui/SearchInput";
import Tabs from "@/components/ui/Tabs";
import { IconSliders } from "@/components/ui/Icons";
import { SkeletonRows } from "@/components/ui/States";
import AdCard from "@/features/feed/AdCard";
import PlazaFeedLoader from "@/features/feed/PlazaFeedLoader";
import { getVisibleLocalPosts, reconcileLocalPosts } from "@/lib/api/posts/local";
import type { PlazaPage } from "@/lib/api/posts/queries";
import { featureFlags, forumEnabled, forumBoards, homeTabs, postCategories, postSorts } from "@/lib/config";
import type { AdSlot, Post } from "@/lib/types";
import { cn } from "@/lib/utils";

/* 非首屏频道按需加载（2026-12-07 首屏性能批）：
   论坛/官方/关注在用户第一次点开之前完全不挂载，组件代码也不进首屏 chunk。
   锁定「首次访问才挂载 + 之后一直保留」——切走不卸载，筛选、列表与滚动位置都不丢
   （滚动位置由 scrollPositions 保存，面板本身隐藏而非销毁）。
   ssr:false 无渲染差异：三者在 SSR 阶段本来就因「未访问」而不渲染。 */
const WatchNotice = dynamic(() => import("@/features/kits/WatchActions").then(m => m.WatchNotice), { ssr: false });
const CabinetDiscovery = dynamic(() => import("@/features/kits/CabinetDiscovery"), { ssr: false });
const FollowingFeed = dynamic(() => import("@/features/feed/FollowingFeed"), { ssr: false });
const ModelNews = dynamic(() => import("@/features/feed/ModelNews"), {
  ssr: false,
  loading: () => <SkeletonRows count={4} />,
});
const ForumFeedLoader = dynamic(() => import("@/features/feed/ForumFeedLoader"), {
  ssr: false,
  loading: () => <SkeletonRows count={5} />,
});
const OfficialOrgsPanel = dynamic(() => import("@/features/feed/OfficialOrgsPanel"), {
  ssr: false,
  loading: () => <SkeletonRows count={3} />,
});

/* 一级频道：发现 / 关注 / 资讯 / 官方（指南 01）。关注流只读真实 follows 关系，
   未登录与无关注时给空态，不掺演示数据。
   分类筛选沿用原有交互（渠道条左端「分类」开关 → 可收起的 chip 行），本步不动。 */
const channels = [
  homeTabs[0],
  { key: "following", label: "关注" },
  ...homeTabs.slice(1),
];
const EMPTY_FILTER = { keyword: "", category: "", searchOpen: false };
type ChannelFilter = typeof EMPTY_FILTER;

interface HomeTabsProps {
  /** 广场首屏（批次13③：getPlazaFeedPaged 第 1 页结果，PlazaFeedLoader 消费——
   *  旧 plazaPosts 全量 props 退役，搜索过滤与「加载更多」下沉 loader，
   *  ForumFeedLoader/forumInitial 同款结构；matchKeyword/dedupeById 随之迁入） */
  plazaInitial: PlazaPage;
  /** 广场侧边广告位（新品推广横幅；getPlazaAds 一次拉取，不随续页重复）。
   *  2026-12-07：flag 关闭时 page.tsx 传空数组、不再发起查询。 */
  ads: AdSlot[];
}

export default function HomeTabs({ plazaInitial, ads }: HomeTabsProps) {
  const [taste, setTaste] = useState(defaultTaste);
  const [feedItems, setFeedItems] = useState(plazaInitial.items);
  const topics = useMemo(() => Array.from(new Set(
    feedItems.filter(post => !post.isAd).flatMap(post => post.tags ?? []).filter(Boolean)
  )).slice(0, 30), [feedItems]);
  const [hideAds, setHideAds] = useState(false);
  useEffect(() => watchPreferences(() => setHideAds(preferences().hideAds)), []);
  const [activeTab, setActiveTab] = useState<string>(homeTabs[0].key);
  const [channelFilters, setChannelFilters] = useState<Record<string, ChannelFilter>>({});
  const [followingVisited, setFollowingVisited] = useState(false);
  /* 论坛 / 官方同款「首次访问才挂载」（2026-12-07）：此前两个面板始终挂载，
     论坛 20 条帖子行与官方面板在首屏白渲染 + 拉数据。 */
  const [newsVisited, setNewsVisited] = useState(false);
  const [forumVisited, setForumVisited] = useState(false);
  const [officialVisited, setOfficialVisited] = useState(false);
  const scrollPositions = useRef<Record<string, number>>({});
  const pendingScroll = useRef<number | null>(null);
  const { keyword, category, searchOpen } = channelFilters[activeTab] ?? EMPTY_FILTER;
  const plazaFilter = channelFilters.plaza ?? EMPTY_FILTER;
  const followingFilter = channelFilters.following ?? EMPTY_FILTER;
  const forumFilter = channelFilters.forum ?? EMPTY_FILTER;
  const officialFilter = channelFilters.official ?? EMPTY_FILTER;

  useLayoutEffect(() => {
    if (!window.matchMedia?.("(max-width: 959px)").matches || location.hash) return;
    const params = new URLSearchParams(location.search);
    const saved = previousHome();
    if (!saved || params.has("q") || (params.has("tab") && params.get("tab") !== saved.tab)) return;
    setTaste(saved.taste);
    setActiveTab(saved.tab);
    setFollowingVisited(saved.tab === "following");
    setNewsVisited(saved.tab === "news");
    setOfficialVisited(saved.tab === "official");
    setForumVisited(saved.tab === "forum");
    setChannelFilters({ [saved.tab]: { ...EMPTY_FILTER, category: saved.category } });
    setBarShown(saved.tab !== "plaza");
    if (saved.y > 0) return resumeScroll(saved.y);
  }, []);

  useEffect(() => {
    if (!window.matchMedia?.("(max-width: 959px)").matches) return;
    // 在路由切换前取值，避免把 Next 的新页面回顶误记为离开位置。
    let y = window.scrollY;
    const track = () => { if (location.pathname === "/") y = window.scrollY; };
    window.addEventListener("scroll", track, { passive: true });
    return () => {
      window.removeEventListener("scroll", track);
      rememberHome(activeTab, category, keyword ? 0 : y, taste);
    };
  }, [activeTab, category, keyword, taste]);

  const updateFilter = (key: string, patch: Partial<ChannelFilter>) => {
    setChannelFilters((previous) => ({
      ...previous,
      [key]: { ...EMPTY_FILTER, ...previous[key], ...patch },
    }));
  };
  /* 分类筛选（渠道条「分类」开关 → 全部/机娘/机甲 三档 chip）。
     复用 posts.tags 而不是新增字段：分类 = config.postCategories 里的标签别名组，
     服务端走元素级精确匹配 filter，离线回落与本机副本走 matchCategory 同语义。
     `""` = 全部（不筛）。 */
  const [catOpen, setCatOpen] = useState(false);
  /* 收起后筛选**保留**（用户 2026-10-23 明确要求，不照搜索框那样收起即清空）：
     可见性改由按钮上长出的分类名承担——文字标签是非颜色信号（红线）。
     只有显式点「全部」chip 才清除筛选。 */
  /* 官方面板列的是 Organization（无 tags 概念），分类对它无意义 → 整个控件不渲染，
     而不是渲染一个点了没反应的按钮。绝对定位在左端 44px 预留位内，隐藏不推移居中标签 */
  const showCatFilter = activeTab !== "official" && activeTab !== "news";
  /* 论坛面板内部状态：板块筛选 + 排序 + 只看精华（批次11 补充：贴吧精华区） */
  const [board, setBoard] = useState<string>("全部");
  const [sort, setSort] = useState<string>("lastReply");
  const [essenceOnly, setEssenceOnly] = useState(false);
  /* 本机发布的笔记（挂载后读取，SSR 首帧为空 —— 水合安全） */
  const [localPosts, setLocalPosts] = useState<Post[]>([]);

  /* 渠道条「跟着手指走」（2026-12-02 四次修正，方向以用户最终确认为准）：
     - 手指往下划 = 页面回滚（scrollY 变小）→ 顶边栏从顶栏底边被拉出来；
     - 手指往上划 = 继续看下面的内容（scrollY 变大）→ 自动收回，把屏幕让给内容；
     - 首屏仍然收起；搜索/分类展开或已有关键词时强制显示。
     页面已经到顶、滚不动时（y=0）不会有 scroll 事件，「刚进首页就想让它出来」会落空，
     所以另挂两条兜底：顶部往上滚（滚轮/触控板 deltaY<0）或按住往下拖 12px（触摸）
     都直接拉出（照用户录屏里那一下）。
     桌面端恒显（CSS 在 ≥960 覆盖回 sticky，推位占位同时 display:none）。 */
  const [barShown, setBarShown] = useState(false);
  /* 程序化滚动（切 tab / 展开搜索后的复位）不该被方向判定当成用户手指，忽略一小段 */
  const suppressDirUntil = useRef(0);
  useEffect(() => {
    let lastY = window.scrollY || 0;
    let acc = 0;
    let startX = 0;
    let startY = 0;
    /* 方向判定阈值：小于它当抖动（惯性滚动末端的回弹会来回变向） */
    const DIR_EPS = 6;
    /* 顶部下拉 / 上滚阈值 */
    const PULL_EPS = 12;
    const WHEEL_EPS = 4;
    const onScroll = () => {
      const y = window.scrollY || 0;
      const dy = y - lastY;
      lastY = y;
      if (performance.now() < suppressDirUntil.current) return;
      /* 已经到顶：保持现状不判方向（否则顶部最后几像素会来回抖），唤出靠下面两条兜底 */
      if (y <= 0) return;
      acc += dy;
      if (Math.abs(acc) < DIR_EPS) return;
      /* 往回看（往下划）→ 拉出；继续看内容（往上划）→ 收回 */
      setBarShown(acc < 0);
      acc = 0;
    };
    /* 已经在最顶还往上滚：内容滚不动了，这时就是想看上面的东西 → 直接把条拉出来 */
    const onWheel = (e: WheelEvent) => {
      if ((window.scrollY || 0) > 0) return;
      if (e.deltaY < -WHEEL_EPS) setBarShown(true);
    };
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      startX = t.clientX;
      startY = t.clientY;
    };
    const onTouchMove = (e: TouchEvent) => {
      /* 页面还能滚就交给 scroll 判方向，这里只处理「已经到顶还往下拖」 */
      if ((window.scrollY || 0) > 0) return;
      const t = e.touches[0];
      if (!t) return;
      const dy = t.clientY - startY;
      const dx = Math.abs(t.clientX - startX);
      if (dy > PULL_EPS && dy > dx) {
        startY = t.clientY;
        setBarShown(true);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
    };
  }, []);

  /* 渠道条真实高度（搜索/分类展开会变）→ 写进 --lm-cb-h 供推位占位同步长出。
     渠道条是 fixed 不占文档流；没有这个占位，内容不会被「推下去」，看着就还是浮层。 */
  const barRef = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(0);
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    /* ResizeObserver 在 observe 时会先回调一次当前尺寸，无需再手动 offsetHeight：
       水合窗口里同步量高会强制一次布局（2026-12-07 首屏性能批）。 */
    const ro = new ResizeObserver(() => setBarHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const barVisible = barShown || searchOpen || catOpen || Boolean(keyword.trim());

  /* 手机上的三个面板共用 document 滚动：切 tab / 改搜索或分类后若不回位，
     新列表会在旧的 scrollY 处被截断（短面板直接夹到底部，看着像空了）。
     这里在切换后把当前面板顶到吸顶条下方，桌面端同样适用且无副作用。
     用事件回调而不是 effect：显示/隐藏刚 commit 时面板还没布局，双 rAF 等一帧再量。 */
  const scrollToActivePanel = (key: string) => {
    if (typeof window === "undefined") return;
    /* 程序化滚动：接下来 500ms 的方向变化不算用户手指 —— 否则切 tab 时面板复位
       往下滚一点就会被判成「往上滑」，刚点出来的渠道条立刻收回去 */
    suppressDirUntil.current = performance.now() + 500;
    const panel = document.getElementById(`lm-panel-${key}`);
    const topbar = document.querySelector<HTMLElement>(".lm-topbar");
    const channelbar = document.querySelector<HTMLElement>(".lm-channelbar");
    const dock = document.querySelector<HTMLElement>(".lm-channelbar-dock");
    if (!panel) return;
    /* 吸顶占掉多高，取决于渠道条这时是怎么占位的：
       - 移动端：渠道条 fixed，内容是被「推位占位」推下去的 → 只算顶栏 + 占位当前高度；
         且必须取占位**当前**高度而不是条高 —— 收起/展开的过渡里两者不等，用条高会
         多减一份，取消搜索后页面会停在下移后的位置（实测偏 33px）。
       - 桌面端：渠道条 sticky 且本身在文档流里（占位 display:none）→ 顶栏 + 条高。 */
    const docked = dock ? getComputedStyle(dock).display !== "none" : false;
    const stickyH = docked
      ? (dock?.getBoundingClientRect().height ?? 0)
      : (channelbar?.offsetHeight ?? 0);
    const offset = (topbar?.offsetHeight ?? 56) + stickyH;
    const top = panel.getBoundingClientRect().top + window.scrollY - offset - 8;
    window.scrollTo({ top: Math.max(0, top) });
  };
  const scrollNextFrame = (key: string) =>
    requestAnimationFrame(() => requestAnimationFrame(() => scrollToActivePanel(key)));
  useEffect(() => () => {
    if (pendingScroll.current !== null) cancelAnimationFrame(pendingScroll.current);
  }, []);
  const changeTab = (key: string) => {
    if (key === activeTab) return;
    if (pendingScroll.current !== null) cancelAnimationFrame(pendingScroll.current);
    else scrollPositions.current[activeTab] = window.scrollY;
    suppressDirUntil.current = performance.now() + 500;
    if (key === "following") setFollowingVisited(true);
    if (key === "forum" && forumEnabled) setForumVisited(true);
    if (key === "news") setNewsVisited(true);
    if ((key === "news" || activeTab === "news") && window.location.protocol.startsWith("http")) {
      const url = new URL(window.location.href);
      if (key === "news") url.searchParams.set("tab", "news");
      else url.searchParams.delete("tab");
      window.history.replaceState(null, "", url);
    }
    if (key === "official") setOfficialVisited(true);
    setCatOpen(false);
    setActiveTab(key);
    if (window.matchMedia("(max-width: 959px)").matches) setBarShown(true);
    pendingScroll.current = requestAnimationFrame(() => {
      pendingScroll.current = requestAnimationFrame(() => {
        pendingScroll.current = null;
        window.scrollTo({ top: scrollPositions.current[key] ?? 0, behavior: "instant" });
      });
    });
  };
  const changeCategory = (key: string) => {
    updateFilter(activeTab, { category: key });
    scrollNextFrame(activeTab);
  };
  /* 选完分类后，用户一拖动（手指/滚轮）就把分类行收起来（2026-12-03 站长令）：
     选中即达成目的，再把一整行分类留在渠道条里只会压住内容。
     只认 touchmove / wheel 这两种「人手动起来」的信号——changeCategory 自己触发的
     程序化滚动不是用户拖动，不能据此收起（否则刚点完就没了）。 */
  useEffect(() => {
    if (!catOpen) return;
    const close = () => setCatOpen(false);
    window.addEventListener("touchmove", close, { passive: true, once: true });
    window.addEventListener("wheel", close, { passive: true, once: true });
    return () => {
      window.removeEventListener("touchmove", close);
      window.removeEventListener("wheel", close);
    };
  }, [catOpen]);
  const toggleSearch = () => {
    const next = !searchOpen;
    updateFilter(activeTab, next ? { searchOpen: true } : { searchOpen: false, keyword: "" });
    /* 「取消」= 主动关掉这条副栏 → 顺手收回，回到干净的首屏/内容态；
       之后想再用它，往下滑一下就出来（方向规则在 scroll 监听里） */
    if (!next) setBarShown(false);
    scrollNextFrame(activeTab);
  };
  const changeKeyword = (value: string) => {
    const firstInput = !keyword.trim() && Boolean(value.trim());
    updateFilter(activeTab, { keyword: value });
    if (firstInput) scrollNextFrame(activeTab);
  };

  useEffect(() => {
    setLocalPosts(getVisibleLocalPosts());
    /* 旧链接 /?q= 兼容：进入首页时同步为过滤关键词（新入口已统一跳 /search） */
    const params = new URLSearchParams(window.location.search);
    if (!forumEnabled && params.get("tab") === "news") {
      setNewsVisited(true);
      setActiveTab("news");
      setBarShown(true);
    }
    const q = params.get("q");
    if (q) updateFilter(homeTabs[0].key, { keyword: q, searchOpen: true });
    /* 本机副本对账：管理员删帖是服务器硬删，碰不到作者浏览器里的副本，而副本被
       无条件前置合并进两个流 —— 不对账则首页永远挂着一张点进去 404 的卡。
       返回 null = 远程不可达/查询失败（拿不到服务器真相时绝不隐藏用户内容） */
    void reconcileLocalPosts().then((stale) => {
      if (stale) setLocalPosts(getVisibleLocalPosts());
    });
  }, []);

  /* 发现流（批次13③）：取数/搜索过滤/本机帖合并/续页整体下沉 PlazaFeedLoader
     （服务端真分页；关键词状态由本组件按频道保存） */

  /* 论坛流（批次11）：取数/合并/排序整体下沉 ForumFeedLoader（服务端真分页；
     板块/排序/关键词状态由本组件保存） */

  /* 官方列表：取数与搜索过滤下沉 OfficialOrgsPanel（首次点开官方才挂载并取数） */

  return (
    <>
      {/* 推位占位（仅移动端）：渠道条滑出多高，这里就在文档流里长多高 —— 内容整体被
          往下推，才是「页面把渠道条拉出来」而不是浮层淡入（2026-12-02 用户令）。
          高度走 --lm-cb-h，由上面的 ResizeObserver 量好写入；桌面 display:none。 */}
      <div
        className={cn("lm-channelbar-dock", barVisible && "lm-channelbar-dock--shown")}
        style={{ "--lm-cb-h": `${barHeight}px` } as CSSProperties}
        aria-hidden="true"
      />
      {/* 渠道条：白底（居中标签）。**移动端首屏藏在顶栏背后；手指往下划（往回看）
          从底边滑出、手指往上划（继续看内容）自动收回**（2026-12-02 用户令，照小红书）。
          首屏往上滚/下拉也能直接唤出。展开着搜索/分类或已有关键词时强制显示，
          不把正在用的控件藏起来；桌面恒显（CSS ≥960 还原 sticky）。 */}
      <div ref={barRef} className={cn("lm-channelbar", barVisible && "lm-channelbar--shown")}>
        <div className="lm-channelbar__inner">
          <div className="lm-channelbar__row">
            {/* 分类筛选开关（左端，与右端搜索按钮对称，都落在 44px 预留位内 → 居中标签光轴不位移） */}
            {showCatFilter ? (
              <button
                type="button"
                className="lm-channelbar__cat-btn"
                aria-label={
                  catOpen
                    ? "收起分类筛选"
                    : category
                      ? `当前分类：${category}，点开可更改`
                      : "分类筛选"
                }
                aria-expanded={catOpen}
                /* aria-controls 只在展开时挂：收起后 #lm-channelbar-cats 不存在，
                   指向不存在的 id 是无效 ARIA 引用（读屏会报找不到受控元素） */
                {...(catOpen ? { "aria-controls": "lm-channelbar-cats" } : null)}
                onClick={() => setCatOpen((v) => !v)}
              >
                <IconSliders size={16} />
                {/* 收起状态下也看得出筛的是哪一档：文字标签＝非颜色状态信号（红线）。
                    分类名限 2–4 字（见 nav.css 同处的宽度约束说明） */}
                {!catOpen && category ? <span>{category}</span> : null}
              </button>
            ) : null}
            {/* 标签位置固定（小红书式居中文字标签） */}
            <Tabs tabs={channels} activeKey={activeTab} onChange={changeTab} />
            {/* 搜索开关已上移到顶栏（2026-12-01 用户令）：行内不再占位 */}
          </div>
          {/* 分类三档（全部 + config.postCategories）；选中态用 .lm-chip--active 黑底加粗，
              不只靠颜色（红线）。切换频道时恢复各自的分类 */}
          {showCatFilter && catOpen ? (
            <div id="lm-channelbar-cats">
              <ChipRow
                className="lm-channelbar__cats"
                items={[
                  { key: "", label: "全部" },
                  ...postCategories.map((c) => ({ key: c.key, label: c.label })),
                ]}
                activeKey={category}
                onChange={changeCategory}
                ariaLabel="帖子分类筛选"
              />
            </div>
          ) : null}
          {searchOpen ? (
            <div className="lm-channelbar__searchrow">
              <SearchInput
                value={keyword}
                onChange={changeKeyword}
                placeholder="搜索你感兴趣的模型笔记"
                autoFocus
              />
              {/* 搜索开关已不在行内，这里补「取消」保证可关闭；
                  收起即清空关键词 —— 不留看不见却仍生效的筛选 */}
              <button type="button" className="lm-channelbar__cancel" onClick={toggleSearch}>
                取消
              </button>
            </div>
          ) : null}
          {/* 与频道栏共用显隐、滑动和高度测量，不在内容流里额外占位。 */}
          {activeTab === "plaza" && (feedItems.length > 0 || localPosts.length > 0) && (
            <div className="lm-flow-row lm-plaza__sort" role="group" aria-label="发现排序">
              {(["推荐", "最新", "讨论"] as const).map(mode =>
                <button key={mode} aria-pressed={taste.mode === mode} onClick={() => setTaste({ ...taste, mode })}>{mode}</button>)}
              {taste.mode === "推荐" && (topics.length > 0 || taste.tag) && (
                <ChoiceMenu label="优先推荐话题" active={!!taste.tag} value={taste.tag} onChange={tag => setTaste({ ...taste, tag })}
                  options={[{ value: "", label: "全部话题" }, ...Array.from(new Set([taste.tag, ...topics])).filter(Boolean)
                    .map(tag => ({ value: tag, label: "#" + tag }))]} />
              )}
            </div>
          )}
        </div>
      </div>

      <div className={cn("lm-page", activeTab === "plaza" && "lm-plaza-page")}>
        <div className="lm-col" style={{ gap: 12 }}>
          {/* ============ 面板一：发现（小红书式瀑布流） ============ */}
          <div
            id="lm-panel-plaza"
            role="tabpanel"
            aria-labelledby="lm-tab-plaza"
            className="lm-feed-panel"
            style={{ display: activeTab === "plaza" ? "block" : "none" }}
          >
            {/* 新品推广（广告标识明确；**有筛选时一律隐藏**——搜索与分类同待遇，
                否则选了「机甲」还挂着一条与分类无关的推广，看着像筛选没生效） */}
            {!hideAds && featureFlags.plazaAds && (ads?.length ?? 0) > 0 && !plazaFilter.keyword && !plazaFilter.category ? (
              <section style={{ margin: "4px 0 12px" }}>
                <AdCard ad={ads[0]} />
              </section>
            ) : null}

            {featureFlags.modPartsIndex && activeTab === "plaza" && !plazaFilter.keyword && !plazaFilter.category && <><WatchNotice /><CabinetDiscovery /></>}
            <PlazaFeedLoader taste={taste} onFeedItems={setFeedItems} hideAds={hideAds} initial={plazaInitial} keyword={plazaFilter.keyword} category={plazaFilter.category} localPosts={localPosts} />
          </div>

          {/* ============ 面板二：关注（只读真实关注关系） ============ */}
          <div
            id="lm-panel-following"
            role="tabpanel"
            aria-labelledby="lm-tab-following"
            className="lm-feed-panel"
            style={{ display: activeTab === "following" ? "block" : "none" }}
          >
            {followingVisited ? (
              <FollowingFeed
                keyword={followingFilter.keyword}
                category={followingFilter.category}
                onDiscover={() => changeTab("plaza")}
              />
            ) : null}
          </div>

          {/* 面板三：论坛封存时只挂载模型资讯。 */}
          {forumEnabled ? (
            <div
              id="lm-panel-forum"
              role="tabpanel"
              aria-labelledby="lm-tab-forum"
              className="lm-home-constrain"
              style={{ display: activeTab === "forum" ? "block" : "none" }}
            >
              <ChipRow
                items={[{ key: "全部", label: "全部板块" }, ...forumBoards.map((b) => ({ key: b, label: b }))]}
                activeKey={board}
                onChange={setBoard}
                ariaLabel="论坛板块筛选"
                style={{ marginBottom: 8 }}
              />
              <div className="lm-row--between" style={{ marginBottom: 12 }}>
                <span className="lm-row" style={{ gap: 8, alignItems: "center", minWidth: 0 }}>
                  <ChipRow items={[...postSorts]} activeKey={sort} onChange={setSort} ariaLabel="排序方式" />
                  {/* 精华区开关（与排序正交的独立 toggle：贴吧「只看精华」语义） */}
                  <button
                    type="button"
                    className={cn("lm-chip", essenceOnly && "lm-chip--active")}
                    aria-pressed={essenceOnly}
                    style={{ flex: "none" }}
                    onClick={() => setEssenceOnly((v) => !v)}
                  >
                    精华
                  </button>
                </span>
                <Link href="/me" className="lm-meta" style={{ color: "var(--lemo-primary)", flex: "none" }}>
                  我的帖子 ›
                </Link>
              </div>
              {forumVisited ? (
                <ForumFeedLoader
                  board={board}
                  sort={sort}
                  essenceOnly={essenceOnly}
                  category={forumFilter.category}
                  keyword={forumFilter.keyword}
                  localPosts={localPosts}
                />
              ) : null}
            </div>
          ) : (
            <div
              id="lm-panel-news"
              role="tabpanel"
              aria-labelledby="lm-tab-news"
              className="lm-home-constrain"
              style={{ display: activeTab === "news" ? "block" : "none" }}
            >
              {newsVisited ? <ModelNews /> : null}
            </div>
          )}
          {/* ============ 面板四：官方（认证组织与新品信息） ============ */}
          <div
            id="lm-panel-official"
            role="tabpanel"
            aria-labelledby="lm-tab-official"
            className="lm-home-constrain"
            style={{ display: activeTab === "official" ? "block" : "none" }}
          >
            {officialVisited ? <OfficialOrgsPanel keyword={officialFilter.keyword} /> : null}
          </div>
        </div>
      </div>
    </>
  );
}
