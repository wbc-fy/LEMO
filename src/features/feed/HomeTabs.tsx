"use client";

/**
 * 首页四面板：发现 / 关注 / 论坛 / 官方（V3.1 指南 01：一级频道 44px，分类横滑 36px）
 *
 * 结构（对齐指南 390×844 首屏）：
 * - 顶栏（页面组件里）放品牌 + 搜索 + 消息 + 个人中心；
 * - 渠道条：4 个一级频道标签 + 横滑分类 chip 行；移动端首屏隐藏、下滚滑入吸顶
 *   （2026-12-01 用户令，照小红书顶部副栏），展开着搜索/分类时强制显示；
 * - 三面板共用 document 滚动：切频道保住各自滚动位置，筛选变更把面板顶到吸顶条下方。
 *
 * 交互要求：
 * - 标签位置固定；切换不清空各自滚动位置 —— 面板全部保持挂载，非激活面板用 hidden 隐藏；
 * - 论坛流不插商业广告（数据层已过滤，渲染层不再插入广告位）；
 * - 广场商业位必须标"广告"（AdCard / NoteCard 内置标识）；
 * - 关注流仅展示已关注内容（未登录/无内容由 FollowingFeed 自身给诚实空态）。
 *
 * 分类筛选（发现与论坛两面板共享同一份状态）：官方/关注面板不渲染该控件（它们没有
 * tags 概念）；分类维度复用 posts.tags json 列（config.postCategories 是标签别名白名单），
 * 不新增字段。本机发布的笔记（/publish，localStorage）挂载后与服务器对账，剔除已查无行
 * 的副本（管理员删帖是服务器硬删、碰不到本机副本，不对账则首页永远残留一张 404 卡）。
 */
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ChipRow from "@/components/ui/Chips";
import SearchInput from "@/components/ui/SearchInput";
import Tabs from "@/components/ui/Tabs";
import { IconMegaphone } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import AdCard from "@/features/feed/AdCard";
import FollowingFeed from "@/features/feed/FollowingFeed";
import ForumFeedLoader from "@/features/feed/ForumFeedLoader";
import PlazaFeedLoader from "@/features/feed/PlazaFeedLoader";
import OfficialOrgCard from "@/features/feed/OfficialOrgCard";
import { getVisibleLocalPosts, reconcileLocalPosts, type PlazaPage, type PostsPage } from "@/lib/api";
import { HOME_SEARCH_EVENT, featureFlags, forumBoards, homeTabs, postCategories, postSorts } from "@/lib/config";
import type { AdSlot, Organization, Post } from "@/lib/types";
import { cn } from "@/lib/utils";

const channels = [
  homeTabs[0],
  { key: "following", label: "关注" },
  ...homeTabs.slice(1),
];
const categoryItems = [...postCategories].reverse().map(({ key, label }) => ({ key, label }));
const discoverCategories = [{ key: "", label: "推荐" }, ...categoryItems];
const forumCategories = [{ key: "", label: "全部分类" }, ...categoryItems];
const boards = [{ key: "全部", label: "全部板块" }, ...forumBoards.map((board) => ({ key: board, label: board }))];

interface HomeTabsProps {
  plazaInitial: PlazaPage;
  ads: AdSlot[];
  forumInitial: PostsPage;
  orgs: Organization[];
  children?: ReactNode;
}

export default function HomeTabs({ plazaInitial, ads, forumInitial, orgs, children }: HomeTabsProps) {
  const [activeTab, setActiveTab] = useState<string>(channels[0].key);
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("");
  const [board, setBoard] = useState("全部");
  const [sort, setSort] = useState("lastReply");
  const [essenceOnly, setEssenceOnly] = useState(false);
  const [localPosts, setLocalPosts] = useState<Post[]>([]);
  const [restored, setRestored] = useState(false);
  /* 各面板自己的滚动位置（指南 01：切频道保留滚动） */
  const scrollByPanel = useRef<Record<string, number>>({});

  /* 搜索框「点击出现」：默认收起，吸顶条少占一行；收起即清空关键词，
     不留一个看不见却仍在生效的筛选。关键词从别处来（顶栏搜索/深链 ?q=）→
     自动展开，避免"在筛但看不见搜索框"；桌面端渠道条搜索行由 CSS 隐藏。 */
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => {
    if (keyword.trim()) setSearchOpen(true);
  }, [keyword]);

  /* 渠道条「滚动才滑入」（2026-12-01 用户令，照小红书顶部副栏）：
     首屏隐藏 → 页面往下滚过阈值滑入吸顶 → 回到顶部自动收起。
     展开着搜索时强制显示：不把用户正在用的控件藏起来。
     桌面端恒显（CSS 在 ≥960 覆盖回固定/隐藏）。 */
  const [barShown, setBarShown] = useState(false);
  useEffect(() => {
    const SHOW_AT = 96;
    const HIDE_AT = 32;
    const onScroll = () => {
      const y = window.scrollY || 0;
      setBarShown((prev) => (prev ? y > HIDE_AT : y > SHOW_AT));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  /* 手机上各面板共用 document 滚动：改分类后若不回位，新列表会在旧的 scrollY
     处被截断（短面板直接夹到底部，看着像空了）。用事件回调而不是 effect：
     显示/隐藏刚 commit 时面板还没布局，双 rAF 等一帧再量。 */
  const barExpanded = barShown || searchOpen || Boolean(keyword.trim());
  const scrollToPanel = (key: string) => {
    if (typeof window === "undefined" || window.scrollY === 0) return;
    requestAnimationFrame(() => {
      const panel = document.getElementById(`lm-panel-${key}`);
      if (!panel) return;
      const topbar = document.querySelector<HTMLElement>(".lm-topbar");
      /* 渠道条只在展开态占位（收起时 fixed + 移出视口），未展开就别减它的高度 */
      const channelbar = barExpanded ? document.querySelector<HTMLElement>(".lm-channelbar") : null;
      const offset = (topbar?.offsetHeight ?? 56) + (channelbar?.offsetHeight ?? 0);
      window.scrollTo({ top: Math.max(0, panel.getBoundingClientRect().top + window.scrollY - offset) });
    });
  };

  const changeTab = (key: string) => {
    if (key === activeTab) return;
    if (typeof window !== "undefined") scrollByPanel.current[activeTab] = window.scrollY;
    setActiveTab(key);
    if (typeof window !== "undefined") {
      // 目标位置在下一帧才可量（面板刚由 hidden 切显），双 rAF 后落位
      const target = scrollByPanel.current[key] ?? 0;
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, target)));
    }
  };
  const changeCategory = (key: string) => {
    setCategory(key);
    scrollToPanel(activeTab);
  };
  const toggleSearch = () => {
    const next = !searchOpen;
    if (!next) setKeyword("");
    setSearchOpen(next);
    /* 收起后按当前位置重判渠道条：滚动监听只在滚动时更新，不在这里顺手收，
       「取消」后面板会僵在半空（用户已回到顶部却还挂着一条副栏） */
    if (!next && typeof window !== "undefined") setBarShown((window.scrollY || 0) > 32);
    scrollToPanel(activeTab);
  };
  const changeKeyword = (value: string) => {
    const firstInput = !keyword.trim() && Boolean(value.trim());
    setKeyword(value);
    if (firstInput) scrollToPanel(activeTab);
  };

  /* 顶栏搜索图标 → 唤出渠道条并展开输入框（关键词状态只有一份，见 HomeSearchEntry 头注） */
  useEffect(() => {
    const onSearchRequest = () => {
      setBarShown(true);
      setSearchOpen(true);
    };
    window.addEventListener(HOME_SEARCH_EVENT, onSearchRequest);
    return () => window.removeEventListener(HOME_SEARCH_EVENT, onSearchRequest);
  }, []);

  useEffect(() => {
    setLocalPosts(getVisibleLocalPosts());
    // 旧的首页 ?q= 深链继续提供笔记筛选，新搜索由顶栏统一进入 /search。
    const q = new URLSearchParams(window.location.search).get("q");
    if (q?.trim()) setKeyword(q);
    try {
      const saved = JSON.parse(sessionStorage.getItem("lemo.home.channels") ?? "{}");
      if (channels.some(({ key }) => key === saved.channel)) setActiveTab(saved.channel);
      if (categoryItems.some(({ key }) => key === saved.category)) setCategory(saved.category);
    } catch { /* 存储不可用时使用首页默认状态 */ }
    setRestored(true);
    // 远程确认内容被删除后才隐藏相应本机副本。
    let active = true;
    void reconcileLocalPosts().then((stale) => {
      if (active && stale) setLocalPosts(getVisibleLocalPosts());
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!restored) return;
    try { sessionStorage.setItem("lemo.home.channels", JSON.stringify({ channel: activeTab, category })); } catch { /* 状态仍在本页保存 */ }
  }, [restored, activeTab, category]);

  /* 分类控件只对发现/论坛有意义（官方列的是 Organization，关注流按关系取数） */
  const showCategories = activeTab === "plaza" || activeTab === "forum";

  const orgItems = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return orgs
      .filter((org) => !query || org.name.toLowerCase().includes(query) || org.intro.toLowerCase().includes(query))
      .sort((a, b) => Number(b.verified) - Number(a.verified));
  }, [orgs, keyword]);

  return (
    <>
      {/* 渠道条：白底吸顶（居中标签 + 横滑分类）。**移动端首屏隐藏，往下滚过阈值才滑入**，
          回到顶部自动收起（2026-12-01 用户令，照小红书顶部副栏）。展开着搜索或已有关键词
          时强制显示，不把正在用的控件藏起来；桌面恒显（CSS ≥960 还原）。 */}
      <div className={cn("lm-channelbar lm-v3-home-channels", barExpanded && "lm-channelbar--shown")}>
        <div className="lm-channelbar__inner">
          <Tabs tabs={channels} activeKey={activeTab} onChange={changeTab} />
          {/* 分类横滑（指南 01：36px 横滑分类）：发现与论坛用不同首项文案，共享同一份
              筛选状态；选中态 .lm-chip--active 不只有颜色（文字加粗）。 */}
          {showCategories ? (
            <ChipRow
              className="lm-v3-home-categories"
              items={activeTab === "plaza" ? discoverCategories : forumCategories}
              activeKey={category}
              onChange={changeCategory}
              ariaLabel="帖子分类筛选"
            />
          ) : null}
          {searchOpen ? (
            <div className="lm-channelbar__searchrow">
              <SearchInput
                value={keyword}
                onChange={changeKeyword}
                placeholder="搜索你感兴趣的模型笔记"
                autoFocus
              />
              {/* 搜索开关在顶栏，这里补「取消」保证可关闭；收起即清空关键词 */}
              <button type="button" className="lm-channelbar__cancel" onClick={toggleSearch}>
                取消
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="lm-page lm-v3-home-content">
        {children ? <div className="lm-v3-home-announcement">{children}</div> : null}

        <div id="lm-panel-plaza" role="tabpanel" aria-labelledby="lm-tab-plaza" hidden={activeTab !== "plaza"}>
          {featureFlags.plazaAds && ads.length > 0 && !keyword && !category ? (
            <section className="lm-v3-home-announcement">
              <AdCard ad={ads[0]} />
            </section>
          ) : null}
          <PlazaFeedLoader initial={plazaInitial} keyword={keyword} category={category} localPosts={localPosts} />
        </div>

        <div id="lm-panel-following" role="tabpanel" aria-labelledby="lm-tab-following" hidden={activeTab !== "following"}>
          {activeTab === "following" ? <FollowingFeed onDiscover={() => changeTab("plaza")} /> : null}
        </div>

        <div id="lm-panel-forum" role="tabpanel" aria-labelledby="lm-tab-forum" className="lm-home-constrain" hidden={activeTab !== "forum"}>
          <ChipRow
            className="lm-v3-home-forum-boards"
            items={boards}
            activeKey={board}
            onChange={setBoard}
            ariaLabel="论坛板块筛选"
          />
          <div className="lm-row--between lm-v3-home-forum-tools">
            <div className="lm-row lm-v3-home-forum-options">
              <ChipRow items={[...postSorts]} activeKey={sort} onChange={setSort} ariaLabel="排序方式" />
              <button
                type="button"
                className={cn("lm-chip", essenceOnly && "lm-chip--active")}
                aria-pressed={essenceOnly}
                onClick={() => setEssenceOnly((value) => !value)}
              >
                精华
              </button>
            </div>
            <Link href="/me/posts" className="lm-meta lm-v3-home-forum-link">我的帖子 ›</Link>
          </div>
          <ForumFeedLoader
            initial={forumInitial}
            board={board}
            sort={sort}
            essenceOnly={essenceOnly}
            category={category}
            keyword={keyword}
            localPosts={localPosts}
          />
        </div>

        <div id="lm-panel-official" role="tabpanel" aria-labelledby="lm-tab-official" className="lm-home-constrain" hidden={activeTab !== "official"}>
          {orgItems.length === 0 ? (
            <EmptyState icon={<IconMegaphone size={40} strokeWidth={1.5} />} text="没有找到相关官方账号" />
          ) : (
            <div className="lm-col lm-v3-home-panel-stack">
              {orgItems.map((org) => <OfficialOrgCard key={org.id} org={org} />)}
            </div>
          )}
          <p className="lm-meta lm-v3-home-footnote">认证仅代表身份核验</p>
        </div>
      </div>
    </>
  );
}
