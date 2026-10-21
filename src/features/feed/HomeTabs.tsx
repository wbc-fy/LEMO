"use client";

/**
 * 首页三面板：发现 / 论坛 / 官方（向小红书看齐）
 * 交互要求：
 * - 标签位置固定；切换不清空各自滚动位置 —— 三个面板全部保持挂载，
 *   非激活面板用 display:none 隐藏，各自的筛选/滚动状态天然保留；
 * - 论坛流不插商业广告（数据层已过滤，渲染层不再插入广告位）；
 * - 广场商业位必须标"广告"（AdCard / NoteCard 内置标识）。
 * 结构（向小红书看齐）：白色吸顶渠道条（居中标签 + 搜索胶囊）独立于内容区，
 * 内容区走 .lm-page 限宽容器；发现流为多列瀑布流笔记卡（NoteCard + WaterfallFeed），
 * 宽屏靠增加列数自然铺满，不再使用侧边栏。
 * 本机发布的笔记（/publish，localStorage）挂载后合并进对应流置顶展示。
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import ChipRow from "@/components/ui/Chips";
import SearchInput from "@/components/ui/SearchInput";
import Tabs from "@/components/ui/Tabs";
import { IconMegaphone } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import AdCard from "@/features/feed/AdCard";
import ContinueBuildBar from "@/features/feed/ContinueBuildBar";
import ForumFeedLoader from "@/features/feed/ForumFeedLoader";
import PlazaFeedLoader from "@/features/feed/PlazaFeedLoader";
import OfficialOrgCard from "@/features/feed/OfficialOrgCard";
import { getLocalPosts, type PlazaPage, type PostsPage } from "@/lib/api";
import { featureFlags, forumBoards, homeTabs, postSorts } from "@/lib/config";
import type { AdSlot, Organization, Post } from "@/lib/types";
import { cn } from "@/lib/utils";

interface HomeTabsProps {
  /** 广场首屏（批次13③：getPlazaFeedPaged 第 1 页结果，PlazaFeedLoader 消费——
   *  旧 plazaPosts 全量 props 退役，搜索过滤与「加载更多」下沉 loader，
   *  ForumFeedLoader/forumInitial 同款结构；matchKeyword/dedupeById 随之迁入） */
  plazaInitial: PlazaPage;
  /** 广场侧边广告位（新品推广横幅；getPlazaAds 一次拉取，不随续页重复） */
  ads: AdSlot[];
  /** 论坛首屏（批次11：getPostsPaged 第 1 页结果，ForumFeedLoader 消费；
   *  chip 切换与「加载更多」走客户端续查，RSC props 只供首屏） */
  forumInitial: PostsPage;
  /** 官方组织列表 */
  orgs: Organization[];
}

export default function HomeTabs({ plazaInitial, ads, forumInitial, orgs }: HomeTabsProps) {
  const [activeTab, setActiveTab] = useState<string>(homeTabs[0].key);
  const [keyword, setKeyword] = useState("");
  /* 论坛面板内部状态：板块筛选 + 排序 + 只看精华（批次11 补充：贴吧精华区） */
  const [board, setBoard] = useState<string>("全部");
  const [sort, setSort] = useState<string>("lastReply");
  const [essenceOnly, setEssenceOnly] = useState(false);
  /* 本机发布的笔记（挂载后读取，SSR 首帧为空 —— 水合安全） */
  const [localPosts, setLocalPosts] = useState<Post[]>([]);

  useEffect(() => {
    setLocalPosts(getLocalPosts());
    /* 桌面顶导航搜索提交跳 /?q=：进入首页时同步为过滤关键词 */
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setKeyword(q);
  }, []);

  /* 发现流（批次13③）：取数/搜索过滤/本机帖合并/续页整体下沉 PlazaFeedLoader
     （服务端真分页；关键词状态仍在本组件——三面板共享搜索框不动） */

  /* 论坛流（批次11）：取数/合并/排序整体下沉 ForumFeedLoader（服务端真分页；
     板块/排序/关键词状态仍在本组件——chip UI 与三面板挂载结构不动） */

  /* 官方列表：搜索过滤；认证组织排前 */
  const orgItems = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return [...(orgs ?? [])]
      .filter((o) => !kw || o.name.toLowerCase().includes(kw) || o.intro.toLowerCase().includes(kw))
      .sort((a, b) => Number(b.verified) - Number(a.verified));
  }, [orgs, keyword]);

  return (
    <>
      {/* 渠道条：白色吸顶（标签 + 搜索），与顶栏白底连成整体 */}
      <div className="lm-channelbar">
        <div className="lm-channelbar__inner">
          {/* 标签位置固定（小红书式居中文字标签） */}
          <Tabs tabs={[...homeTabs]} activeKey={activeTab} onChange={setActiveTab} />
          <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索你感兴趣的模型笔记" />
        </div>
      </div>

      <div className="lm-page">
        <div className="lm-col" style={{ gap: 12 }}>
          {/* ============ 面板一：发现（小红书式瀑布流） ============ */}
          <div
            id="lm-panel-plaza"
            role="tabpanel"
            aria-labelledby="lm-tab-plaza"
            style={{ display: activeTab === "plaza" ? "block" : "none" }}
          >
            {/* 继续拼装：LEMO 核心入口，本机有进度显示进度卡，无进度显示引导条 */}
            <ContinueBuildBar />

            {/* 新品推广（广告标识明确；搜索时隐藏推广，聚焦结果） */}
            {featureFlags.plazaAds && (ads?.length ?? 0) > 0 && !keyword ? (
              <section style={{ margin: "4px 0 12px" }}>
                <AdCard ad={ads[0]} />
              </section>
            ) : null}

            <PlazaFeedLoader initial={plazaInitial} keyword={keyword} localPosts={localPosts} />
          </div>

          {/* ============ 面板二：论坛（单列帖子 + 板块筛选 + 排序；无广告） ============ */}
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
            <ForumFeedLoader
              initial={forumInitial}
              board={board}
              sort={sort}
              essenceOnly={essenceOnly}
              keyword={keyword}
              localPosts={localPosts}
            />
          </div>

          {/* ============ 面板三：官方（认证组织与新品信息） ============ */}
          <div
            id="lm-panel-official"
            role="tabpanel"
            aria-labelledby="lm-tab-official"
            className="lm-home-constrain"
            style={{ display: activeTab === "official" ? "block" : "none" }}
          >
            {orgItems.length === 0 ? (
              <EmptyState icon={<IconMegaphone size={40} strokeWidth={1.5} />} text="没有找到相关官方账号" />
            ) : (
              <div className="lm-col" style={{ gap: 12 }}>
                {orgItems.map((org) => (
                  <OfficialOrgCard key={org.id} org={org} />
                ))}
              </div>
            )}
            <p className="lm-meta" style={{ marginTop: 16, textAlign: "center" }}>
              官方认证表示身份核验，不构成质量担保
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
