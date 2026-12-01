"use client";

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
import { featureFlags, forumBoards, homeTabs, postCategories, postSorts } from "@/lib/config";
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
  const [legacySearch, setLegacySearch] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("");
  const [board, setBoard] = useState("全部");
  const [sort, setSort] = useState("lastReply");
  const [essenceOnly, setEssenceOnly] = useState(false);
  const [localPosts, setLocalPosts] = useState<Post[]>([]);
  const [restored, setRestored] = useState(false);
  const scrollByPanel = useRef<Record<string, number>>({});

  const scrollToPanel = (key: string) => {
    if (window.scrollY === 0) return;
    requestAnimationFrame(() => {
      const panel = document.getElementById(`lm-panel-${key}`);
      const topbar = document.querySelector<HTMLElement>(".lm-v3-home-topbar");
      const channelbar = document.querySelector<HTMLElement>(".lm-v3-home-channels");
      if (!panel) return;
      const offset = (topbar?.offsetHeight ?? 0) + (channelbar?.offsetHeight ?? 0);
      window.scrollTo({ top: Math.max(0, panel.getBoundingClientRect().top + window.scrollY - offset) });
    });
  };

  useEffect(() => {
    setLocalPosts(getVisibleLocalPosts());
    // 旧的首页 ?q= 深链继续提供笔记筛选，新搜索由顶栏统一进入 /search。
    const q = new URLSearchParams(window.location.search).get("q");
    if (q?.trim()) {
      setKeyword(q);
      setLegacySearch(true);
    }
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

  const orgItems = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return orgs
      .filter((org) => !query || org.name.toLowerCase().includes(query) || org.intro.toLowerCase().includes(query))
      .sort((a, b) => Number(b.verified) - Number(a.verified));
  }, [orgs, keyword]);

  return (
    <>
      <div className="lm-channelbar lm-v3-home-channels">
        <div className="lm-channelbar__inner">
          <Tabs
            tabs={channels}
            activeKey={activeTab}
            onChange={(key) => {
              if (key === activeTab) return;
              scrollByPanel.current[activeTab] = window.scrollY;
              setActiveTab(key);
              requestAnimationFrame(() => window.scrollTo(0, scrollByPanel.current[key] ?? 0));
            }}
          />
          {activeTab === "plaza" || activeTab === "forum" ? (
            <ChipRow
              className="lm-v3-home-categories"
              items={activeTab === "plaza" ? discoverCategories : forumCategories}
              activeKey={category}
              onChange={(key) => {
                setCategory(key);
                scrollToPanel(activeTab);
              }}
              ariaLabel="帖子分类筛选"
            />
          ) : null}
          {legacySearch && activeTab !== "following" ? (
            <SearchInput value={keyword} onChange={setKeyword} placeholder="筛选首页内容" />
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
          {activeTab === "following" ? <FollowingFeed onDiscover={() => setActiveTab("plaza")} /> : null}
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
            <Link href="/me" className="lm-meta lm-v3-home-forum-link">我的帖子 ›</Link>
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
