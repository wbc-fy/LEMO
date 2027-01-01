"use client";

/**
 * 指南 02 搜索结果区（展示层）。
 * 综合 = 分组：模型档案 → 用户 → 改件作品 → 笔记 → 预拼装；
 * 单标签 = 该类型完整列表 + 加载更多；空结果保留关键词并给「清除筛选」。
 *
 * V3.1.5 搜索可靠性：
 * - **分组各自展示** loading / error / empty：任何一组失败都不再把整页打成错误，
 *   预拼装的静态目录不受资料库失败影响；
 * - 渲染前再校验结果归属（query / category），不匹配就按"加载中"处理，避免旧结果闪回；
 * - 翻页用 state.page / totalPages 判断，失败保留已加载结果并给「重试」；
 * - 改件筛选无结果时筛选器仍然可见（否则用户无法改回）。
 */
import { Fragment, useState } from "react";
import { firstGroup, searchIntent } from "@/lib/searchIntent";
import { useKitCover } from "@/features/kits/KitCovers";
import { listCover } from "@/lib/listCover";
import type { Kit } from "@/lib/types";
import { displayKitTitle } from "@/lib/kitText";
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import SectionHeader from "@/components/ui/SectionHeader";
import { EmptyState, SkeletonGrid, SkeletonRows } from "@/components/ui/States";
import NoteCard from "@/components/post/NoteCard";
import ModelCard from "@/features/build/ModelCard";
import ModPartCard from "@/features/modparts/ModPartCard";
import FollowButton from "@/features/profile/FollowButton";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import type { ModPartDesigner, UserEntry } from "@/lib/api";
import type { BuildModelSummary, ModPart, Post } from "@/lib/types";
import PartCategoryFilter from "@/features/search/PartCategoryFilter";
import type { SearchTab } from "@/features/search/searchUtils";
import type { KitResults } from "./useKitResults";
import { Insignia, Seal } from "@/features/modparts/DesignerBadges";

export interface SearchPartState {
  items: ModPart[];
  total: number;
  /** API 返回的当前页（0 = 还没成功取过） */
  page: number;
  totalPages: number;
  /** 首屏/换词/换筛选加载（骨架屏） */
  loading: boolean;
  /** 翻页加载（"加载更多"按钮内） */
  loadingMore: boolean;
  error: boolean;
  /** 该结果属于哪个查询词/筛选（渲染时校验归属） */
  query: string;
  category: string;
}
export interface SearchNoteState {
  items: Post[];
  total: number;
  page: number;
  totalPages: number;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
  query: string;
}
type SearchUser = ModPartDesigner & Partial<Pick<UserEntry, "codes" | "works">>;

export interface SearchUserState {
  total: number;
  page: number;
  totalPages: number;
  loadingMore: boolean;
  items: SearchUser[];
  loading: boolean;
  error: boolean;
  query: string;
}

const typeLabel = (part: ModPart) => (canPreviewModPart(part) ? "3D 体验" : "图文展示");

function GroupError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <p className="lm-meta lm-search-page__group-error">
      {what}加载失败。
      <button type="button" className="lm-search-page__more" onClick={onRetry}>
        重试
      </button>
    </p>
  );
}

function UserRow({ user }: { user: SearchUser }) {
  const intro = (user.bio ?? "").split("·")[0].trim();
  const certified = user.codes?.includes("certified") ?? false;
  return (
    <div className="lm-search-page__designer">
      <AvatarLink handle={user.handle} name={user.name} cover={user.avatar} size={44} artSize={24} />
      <div className="lm-search-page__designer-text">
        <span className="lm-search-page__designer-title">
          {/* 空 handle（历史账号/异常资料）不渲染主页链接，只显示名称 */}
          {user.handle ? (
            <Link href={`/u/${encodeURIComponent(user.handle)}`} className="lm-search-page__designer-name lm-ellipsis-1">
              {user.name}
            </Link>
          ) : (
            <span className="lm-search-page__designer-name lm-ellipsis-1">{user.name}</span>
          )}
          {/* 认证位读 designer_grants；official 是旧「官方认证」位，继续显示以兼容存量账号 */}
          {certified ? (
            <Insignia code="certified" />
          ) : user.official ? (
            <span className="lm-search-page__designer-badge">
              <Seal size={13} />
              官方认证
            </span>
          ) : null}
        </span>
        <span className="lm-meta lm-ellipsis-1">
          {user.worksCount > 0 ? `${user.worksCount} 件作品` : "暂无公开作品"}{intro ? " · " + intro : ""}
        </span>
      </div>
      <span className="lm-search-page__designer-follow">
        <FollowButton profileUserId={user.id} compact />
      </span>
    </div>
  );
}

function UserStrip({ works }: { works: ModPart[] }) {
  if (!works.length) return null;
  return (
    <div className="lm-search-page__strip">
      {works.slice(0, 3).map((part) => (
        <Link key={part.id} href={`/mod-parts/${part.id}`} className="lm-search-page__strip-item" aria-label={`查看改件：${part.title}`}>
          <Cover
            cover={
              part.effectPhotos[0]?.url
                ? { gradient: ["#e6eaf0", "#f2f5f8"], url: part.effectPhotos[0].url }
                : { gradient: ["#e6eaf0", "#f2f5f8"] }
            }
            ratio="1-1"
            artSize={24}
          />
        </Link>
      ))}
    </div>
  );
}

export { KitHit };

function PartsGrid({ parts }: { parts: ModPart[] }) {
  return (
    <div className="lm-grid-2col">
      {parts.map((part) => (
        <ModPartCard key={part.id} part={part} typeLabel={typeLabel(part)} showLikeCount />
      ))}
    </div>
  );
}

function KitHit({ kit, priority, detail }: { kit: Kit; priority: boolean; detail?: string }) {
  const preview = useKitCover(kit);
  const original = kit.imageUrl || kit.photos?.[0]?.url || preview?.image;
  const [failed, setFailed] = useState<string>();
  const thumb = original && listCover(original);
  const src = failed === thumb ? original : thumb;
  const title = displayKitTitle(kit);
  const credit = kit.photoCredit || preview?.site;
  return <Link prefetch={false} href={`/kits/${encodeURIComponent(kit.id)}`}>
    <span className="lm-search-page__kit-art">
      {src && src !== failed ? <img alt="" width={88} height={88} src={src}
        loading={priority ? "eager" : "lazy"} decoding="async" onError={() => setFailed(src)} />
        : kit.brand || "暂无图片"}
    </span>
    <div>
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
      <span>{[kit.brand, kit.grade !== "other" && kit.grade, kit.scale, kit.version,
        kit.productNo && `品番 ${kit.productNo}`].filter(Boolean).join(" · ")}</span>
      {credit && <span>图源 · {credit}</span>}
    </div>
  </Link>;
}

function KitGroup({ kits, preview, onMore }: { kits: KitResults; preview: boolean; onMore: () => void }) {
  const { filter } = searchIntent(kits.query);
  if (kits.error && !kits.page) return <GroupError what={filter?.budget ? "模型或今日报价" : "模型档案"} onRetry={kits.next} />;
  if (!kits.page) return <SkeletonRows count={1} />;
  if (!kits.items.length && !filter) return null;
  const snapshot = kits.snapshot;
  return (
    <section className="lm-search-page__section">
      <SectionHeader title={kits.kind === "similar" ? "未找到完全匹配的模型 · 相近型号" :
        kits.kind === "suggested" ? "未找到相关模型 · 试试这些" : "模型档案"} extra={preview && kits.total > 3 ? (
        <button type="button" className="lm-search-page__more" onClick={onMore}>查看全部 {kits.total} 款 ›</button>
      ) : null} />
      {filter?.budget && snapshot && <p className="lm-meta">
        按今日各平台最低参考价筛选{snapshot.missing > 0 && `，${snapshot.missing} 款暂无报价，未计入结果`}
      </p>}
      {!kits.items.length && <p className="lm-meta" role="status">
        {!snapshot?.candidates ? filter?.recent ? "近 30 天没有匹配的发售记录" : "没有找到匹配的型号" :
          snapshot.missing === snapshot.candidates ? "匹配型号今天均无有效报价" : "没有符合预算的型号"}
      </p>}
      <div className="lm-search-page__kits">
        {(preview ? kits.items.slice(0, 3) : kits.items).map((kit, i) => (
          <KitHit key={kit.id} kit={kit} priority={i < 4} detail={snapshot?.labels.get(kit.id)} />
        ))}
      </div>
      {!preview && kits.error && <GroupError what="更多模型档案" onRetry={kits.next} />}
      {!preview && kits.more && !kits.error && (
        <Button block variant="soft" disabled={kits.loading} onClick={kits.next}>
          {kits.loading ? "正在加载更多…" : `加载更多模型（${kits.items.length}/${kits.total}）`}
        </Button>
      )}
    </section>
  );
}

export default function SearchResults({
  siteCount = 0,
  selectedKit,
  tab,
  query,
  models,
  kits,
  parts,
  notes,
  users,
  partCategory,
  onPartCategory,
  onSeeMore,
  onLoadMoreParts,
  onLoadMoreNotes,
  onRetryParts,
  onRetryNotes,
  onLoadMoreUsers,
  onRetryUsers,
  onClear,
}: {
  siteCount?: number;
  selectedKit?: boolean;
  tab: SearchTab;
  query: string;
  models: BuildModelSummary[];
  kits: KitResults;
  parts: SearchPartState;
  notes: SearchNoteState;
  users: SearchUserState;
  /** 改件作品分组的品类筛选（概念图「筛选 ⌄」） */
  partCategory: string;
  onPartCategory: (next: string) => void;
  onSeeMore: (next: SearchTab) => void;
  onLoadMoreParts: () => void;
  onLoadMoreNotes: () => void;
  onRetryParts: () => void;
  onRetryNotes: () => void;
  onLoadMoreUsers: () => void;
  onRetryUsers: () => void;
  onClear: () => void;
}) {
  /* 渲染层归属校验：结果不属于当前词/筛选就当作"还没到"，绝不显示旧数据 */
  const partsOwned = parts.query === query && parts.category === partCategory;
  const notesOwned = notes.query === query;
  const usersOwned = users.query === query;

  const p: SearchPartState = partsOwned ? parts : {
    items: [], total: 0, page: 0, totalPages: 0, loading: true, loadingMore: false, error: false,
    query, category: partCategory,
  };
  const n: SearchNoteState = notesOwned ? notes : {
    items: [], total: 0, page: 0, totalPages: 0, loading: true, loadingMore: false, error: false, query,
  };
  const d: SearchUserState = usersOwned
    ? users
    : { items: [], total: 0, page: 0, totalPages: 0, loading: true, loadingMore: false, error: false, query };

  const partsError = p.error;
  const notesError = n.error;
  const usersError = d.error;

  const partsPageFailed = partsError && p.items.length > 0;
  const notesPageFailed = notesError && n.items.length > 0;

  const usersPageFailed = usersError && d.items.length > 0;
  const loadMoreUsers = (
    <>
      {!d.loading && !d.loadingMore && !usersPageFailed && d.page < d.totalPages ? (
        <Button variant="soft" block onClick={onLoadMoreUsers}>
          加载更多（{d.items.length}/{d.total}）
        </Button>
      ) : null}
      {d.loadingMore ? <p className="lm-meta">正在加载更多…</p> : null}
      {usersPageFailed ? <GroupError what="更多用户" onRetry={onLoadMoreUsers} /> : null}
    </>
  );

  const loadMoreParts = (
    <>
      {!p.loading && !p.loadingMore && !partsPageFailed && p.page < p.totalPages ? (
        <Button variant="soft" block onClick={onLoadMoreParts}>
          加载更多（{p.items.length}/{p.total}）
        </Button>
      ) : null}
      {p.loadingMore ? <p className="lm-meta">正在加载更多…</p> : null}
      {partsError && p.items.length ? (
        <GroupError what="更多改件" onRetry={onLoadMoreParts} />
      ) : null}
    </>
  );

  const loadMoreNotes = (
    <>
      {!n.loading && !n.loadingMore && !notesPageFailed && n.page < n.totalPages ? (
        <Button variant="soft" block onClick={onLoadMoreNotes}>
          加载更多（{n.items.length}/{n.total}）
        </Button>
      ) : null}
      {n.loadingMore ? <p className="lm-meta">正在加载更多…</p> : null}
      {notesError && n.items.length ? <GroupError what="更多笔记" onRetry={onLoadMoreNotes} /> : null}
    </>
  );

  if ((tab === "all" || tab === "models") && searchIntent(query).filter) {
    if (siteCount && kits.page && !kits.items.length && !kits.error) return null;
    return <div className="lm-search-page__groups">
      <KitGroup kits={kits} preview={tab === "all"} onMore={() => onSeeMore("models")} />
    </div>;
  }
  if (tab === "all") {
    const first = firstGroup(query, d.items[0], selectedKit);
    const groups = {
      models: <KitGroup kits={kits} preview onMore={() => onSeeMore("models")} />,
      users: <>
        {d.items.length ? (
          <section className="lm-search-page__section lm-search-page__section--designer">
            <SectionHeader
              title="用户"
              extra={
                <button type="button" className="lm-search-page__more" onClick={() => onSeeMore("users")}>
                  查看更多 ›
                </button>
              }
            />
            <UserRow user={d.items[0]} />
            <UserStrip works={d.items[0].works ?? []} />
            {d.total > 1 ? <p className="lm-meta">共 {d.total} 位用户</p> : null}
          </section>
        ) : null}

        {d.loading && !d.items.length ? <SkeletonRows count={2} /> : null}
        {usersError && !d.items.length ? <GroupError what="用户" onRetry={onRetryUsers} /> : null}
      </>,
      parts: <>
        {/* 改件分组：筛选器与分组头常驻，内部独立展示 loading / error / empty */}
        <section className="lm-search-page__section lm-search-page__section--parts">
          <SectionHeader title="改件作品" extra={<PartCategoryFilter category={partCategory} onChange={onPartCategory} />} />
          {p.items.length ? <PartsGrid parts={p.items.slice(0, 6)} /> : null}
          {p.loading && !p.items.length ? <SkeletonGrid count={2} ratio="4-5" /> : null}
          {partsError && !p.items.length ? <GroupError what="改件" onRetry={onRetryParts} /> : null}
          {!p.loading && !partsError && !p.items.length ? (
            <p className="lm-meta">没有找到「{query}」相关的改件</p>
          ) : null}
        </section>
      </>,
      notes: <>
        {n.items.length ? (
          <section className="lm-search-page__section">
            <SectionHeader
              title="笔记"
              extra={
                <button type="button" className="lm-search-page__more" onClick={() => onSeeMore("notes")}>
                  查看更多 ›
                </button>
              }
            />
            <div className="lm-grid-2col">
              {n.items.slice(0, 2).map((post) => (
                <NoteCard key={post.id} post={post} />
              ))}
            </div>
          </section>
        ) : null}
        {n.loading && !n.items.length ? <SkeletonGrid count={2} ratio="4-5" /> : null}
        {notesError && !n.items.length ? <GroupError what="笔记" onRetry={onRetryNotes} /> : null}
      </>,
    };
    const order = ["models", "users", "parts", "notes"] as const;
    return (
      <div className="lm-search-page__groups">
        {[first, ...order.filter(key => key !== first)].map(key =>
          <Fragment key={key}>{groups[key]}</Fragment>)}

        {models.length ? (
          <section className="lm-search-page__section">
            <SectionHeader
              title="3D 预拼装"
              extra={
                <button type="button" className="lm-search-page__more" onClick={() => onSeeMore("models")}>
                  查看更多 ›
                </button>
              }
            />
            <div className="lm-grid-2col">
              {models.slice(0, 2).map((model) => (
                <ModelCard key={model.id} model={model} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    );
  }

  if (tab === "parts") {
    return (
      <div className="lm-search-page__groups">
        {/* 筛选器始终可见：无结果时也能改回 */}
        <PartCategoryFilter category={partCategory} onChange={onPartCategory} />
        {p.loading && !p.items.length ? <SkeletonGrid count={4} ratio="4-5" /> : null}
        {p.items.length ? <PartsGrid parts={p.items} /> : null}
        {partsError && !p.items.length ? <GroupError what="改件" onRetry={onRetryParts} /> : null}
        {!p.loading && !partsError && !p.items.length ? (
          <EmptyState text={`没有找到「${query}」相关的改件`} />
        ) : null}
        {loadMoreParts}
      </div>
    );
  }

  if (tab === "users") {
    return (
      <div className="lm-search-page__designers">
        {d.loading && !d.items.length ? <SkeletonRows count={4} /> : null}
        {d.items.map((user) => (
          <article key={user.id} className="lm-search-page__user" aria-label={user.name}>
            <UserRow user={user} />
            <UserStrip works={user.works ?? []} />
          </article>
        ))}
        {usersError && !d.items.length ? <GroupError what="用户" onRetry={onRetryUsers} /> : null}
        {!d.loading && !usersError && !d.items.length ? (
          <EmptyState text={`没有找到「${query}」相关的用户`} />
        ) : null}
        {loadMoreUsers}
      </div>
    );
  }

  if (tab === "notes") {
    return (
      <div className="lm-search-page__groups">
        {n.loading && !n.items.length ? <SkeletonGrid count={4} ratio="4-5" /> : null}
        {n.items.length ? (
          <div className="lm-grid-2col">
            {n.items.map((post) => (
              <NoteCard key={post.id} post={post} />
            ))}
          </div>
        ) : null}
        {notesError && !n.items.length ? <GroupError what="笔记" onRetry={onRetryNotes} /> : null}
        {!n.loading && !notesError && !n.items.length ? (
          <EmptyState text={`没有找到「${query}」相关的笔记`} />
        ) : null}
        {loadMoreNotes}
      </div>
    );
  }

  /* 档案加载失败时仍显示匹配的预拼装包。 */
  return (
    <div className="lm-search-page__groups">
      <KitGroup kits={kits} preview={false} onMore={() => onSeeMore("models")} />
      {models.length ? (
        <section className="lm-search-page__section">
          <SectionHeader title="3D 预拼装" />
          <div className="lm-grid-2col">
            {models.map((model) => (
              <ModelCard key={model.id} model={model} />
            ))}
          </div>
        </section>
      ) : !siteCount && kits.page && !kits.items.length ? (
        <EmptyState text={`没有找到「${query}」相关模型`} />
      ) : null}
    </div>
  );
}
