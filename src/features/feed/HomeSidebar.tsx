"use client";

/**
 * 首页广场侧边栏（桌面端 ≥960px 显示，窄屏隐藏）
 * 模块：新品推广（带广告标识）/ 精选收藏集 / 热门话题 / 活跃玩家
 * 目的：利用桌面宽屏空间，让首页信息密度更均衡、不空。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { IconFlame, IconStar } from "@/components/ui/Icons";
import SectionHeader from "@/components/ui/SectionHeader";
import AdCard from "@/features/feed/AdCard";
import type { AdSlot, CollectionSet, User } from "@/lib/types";
import { formatCount } from "@/lib/utils";

interface HomeSidebarProps {
  ads: AdSlot[];
  featuredSets: CollectionSet[];
  /** 热门话题标签（从帖子聚合，点击填入搜索框） */
  hotTags: { tag: string; count: number }[];
  /** 活跃玩家（按关注者排序） */
  users: User[];
  onTagClick: (tag: string) => void;
}

/** 侧边栏统一的模块容器 */
function SideSection({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="lm-panel" style={{ padding: 14, marginBottom: 16 }}>
      <SectionHeader title={title} className="lm-section-title--sm" />
      {children}
    </section>
  );
}

export default function HomeSidebar({ ads, featuredSets, hotTags, users, onTagClick }: HomeSidebarProps) {
  return (
    <div>
      {/* ---- 新品推广（广告标识由 AdCard 内置） ---- */}
      {(ads?.length ?? 0) > 0 ? (
        <section style={{ marginBottom: 16 }}>
          <SectionHeader title="新品推广" />
          <div className="lm-col" style={{ gap: 12 }}>
            {ads.map((ad) => (
              <AdCard key={ad.id} ad={ad} />
            ))}
          </div>
        </section>
      ) : null}

      {/* ---- 精选收藏集（紧凑行式） ---- */}
      {(featuredSets?.length ?? 0) > 0 ? (
        <SideSection title="精选收藏集">
          <div className="lm-col" style={{ gap: 10 }}>
            {featuredSets.slice(0, 4).map((set) => (
              <Link
                key={set.id}
                href={`/u/${set.ownerHandle}/collections/${set.id}`}
                className="lm-row"
                style={{ gap: 10, alignItems: "center", minHeight: 44 }}
                aria-label={`打开收藏集 ${set.title}`}
              >
                <span style={{ width: 44, height: 44, borderRadius: 10, overflow: "hidden", flex: "none" }}>
                  <Cover cover={set.cover} height={44} emojiSize={20} />
                </span>
                <span className="lm-col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <span className="lm-ellipsis-1" style={{ fontSize: 13, fontWeight: 600 }}>{set.title}</span>
                  <span className="lm-meta lm-ellipsis-1">{set.subtitle || `${set.blocks?.length ?? 0} 个模块`}</span>
                </span>
              </Link>
            ))}
          </div>
        </SideSection>
      ) : null}

      {/* ---- 热门话题（点击填入搜索） ---- */}
      {(hotTags?.length ?? 0) > 0 ? (
        <SideSection
          title={
            <span className="lm-row" style={{ gap: 6, alignItems: "center" }}>
              <IconFlame size={17} style={{ color: "var(--lemo-danger)" }} /> 热门话题
            </span>
          }
        >
          <div className="lm-row" style={{ flexWrap: "wrap", gap: 8 }}>
            {hotTags.map(({ tag, count }) => (
              <button key={tag} type="button" className="lm-chip" onClick={() => onTagClick(tag)}>
                #{tag} <span className="lm-meta">{formatCount(count)}</span>
              </button>
            ))}
          </div>
        </SideSection>
      ) : null}

      {/* ---- 活跃玩家 ---- */}
      {(users?.length ?? 0) > 0 ? (
        <SideSection
          title={
            <span className="lm-row" style={{ gap: 6, alignItems: "center" }}>
              <IconStar size={17} style={{ color: "var(--lemo-warning)" }} /> 活跃玩家
            </span>
          }
        >
          <div className="lm-col" style={{ gap: 10 }}>
            {users.slice(0, 5).map((u) => (
              <Link
                key={u.id}
                href={`/u/${u.handle}`}
                className="lm-row"
                style={{ gap: 10, alignItems: "center", minHeight: 44 }}
                aria-label={`访问 ${u.name} 的主页`}
              >
                <span style={{ width: 38, height: 38, borderRadius: "50%", overflow: "hidden", flex: "none" }}>
                  <Cover cover={u.avatar} height={38} emojiSize={18} />
                </span>
                <span className="lm-col" style={{ flex: 1, minWidth: 0, gap: 1 }}>
                  <span className="lm-ellipsis-1" style={{ fontSize: 13, fontWeight: 600 }}>{u.name}</span>
                  <span className="lm-meta lm-ellipsis-1">{u.bio}</span>
                </span>
                <span className="lm-meta" style={{ flex: "none" }}>{formatCount(u.stats?.followers ?? 0)} 关注</span>
              </Link>
            ))}
          </div>
        </SideSection>
      ) : null}
    </div>
  );
}
