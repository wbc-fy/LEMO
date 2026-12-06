"use client";

/**
 * 指南 02 搜索结果区（展示层）。
 * 综合 = 分组：设计师（首行 + 代表作 4 图）→ 改件作品 → 笔记 → 模型；
 * 单标签 = 该类型完整列表 + 加载更多；空结果保留关键词并给「清除筛选」。
 */
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import SectionHeader from "@/components/ui/SectionHeader";
import { EmptyState, ErrorBox, SkeletonGrid, SkeletonRows } from "@/components/ui/States";
import NoteCard from "@/components/post/NoteCard";
import ModelCard from "@/features/build/ModelCard";
import ModPartCard from "@/features/modparts/ModPartCard";
import FollowButton from "@/features/profile/FollowButton";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import type { ModPartDesigner } from "@/lib/api";
import type { BuildModelSummary, ModPart, Post } from "@/lib/types";
import PartCategoryFilter from "@/features/search/PartCategoryFilter";
import type { SearchTab } from "@/features/search/searchUtils";

export interface SearchPartState {
  items: ModPart[];
  total: number;
  /** 首屏/换词加载（骨架屏） */
  loading: boolean;
  /** 翻页加载（"加载更多"按钮内） */
  loadingMore: boolean;
  error: boolean;
}
export interface SearchNoteState {
  items: Post[];
  total: number;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
}
export interface SearchDesignerState {
  items: ModPartDesigner[];
  loading: boolean;
  error: boolean;
}

const typeLabel = (part: ModPart) => (canPreviewModPart(part) ? "3D 体验" : "图文展示");

function DesignerRow({ designer }: { designer: ModPartDesigner }) {
  /* 概念图「详情概览」行：简介第一段 + 作品数（无简介才回落「设计师」） */
  const intro = (designer.bio ?? "").split("·")[0].trim() || "设计师";
  return (
    <div className="lm-search-page__designer">
      <AvatarLink
        handle={designer.handle}
        name={designer.name}
        cover={designer.avatar}
        size={44}
        artSize={24}
      />
      <div className="lm-search-page__designer-text">
        <Link href={`/u/${encodeURIComponent(designer.handle)}`} className="lm-search-page__designer-name lm-ellipsis-1">
          {designer.name}
        </Link>
        <span className="lm-meta lm-ellipsis-1">
          {intro} · {designer.worksCount} 件作品
        </span>
      </div>
      <span className="lm-search-page__designer-follow">
        <FollowButton profileUserId={designer.id} compact />
      </span>
    </div>
  );
}

function DesignerStrip({ works }: { works: ModPart[] }) {
  if (!works.length) return null;
  return (
    <div className="lm-search-page__strip">
      {works.slice(0, 4).map((part) => (
        <Link key={part.id} href={`/mod-parts/${part.id}`} className="lm-search-page__strip-item" aria-label={`查看改件：${part.title}`}>
          <Cover
            cover={part.effectPhotos[0]?.url ? { gradient: ["#e6eaf0", "#f2f5f8"], url: part.effectPhotos[0].url } : { gradient: ["#e6eaf0", "#f2f5f8"] }}
            ratio="1-1"
            artSize={24}
          />
        </Link>
      ))}
    </div>
  );
}

function PartsGrid({ parts }: { parts: ModPart[] }) {
  return (
    <div className="lm-grid-2col">
      {parts.map((part) => (
        <ModPartCard key={part.id} part={part} typeLabel={typeLabel(part)} showLikeCount />
      ))}
    </div>
  );
}

export default function SearchResults({
  tab,
  query,
  models,
  parts,
  notes,
  designers,
  designerWorks,
  partCategory,
  onPartCategory,
  onSeeMore,
  onLoadMoreParts,
  onLoadMoreNotes,
  onRetry,
  onClear,
}: {
  tab: SearchTab;
  query: string;
  models: BuildModelSummary[];
  parts: SearchPartState;
  notes: SearchNoteState;
  designers: SearchDesignerState;
  designerWorks: Record<string, ModPart[]>;
  /** 改件作品分组的品类筛选（概念图「筛选 ⌄」） */
  partCategory: string;
  onPartCategory: (next: string) => void;
  onSeeMore: (next: SearchTab) => void;
  onLoadMoreParts: () => void;
  onLoadMoreNotes: () => void;
  onRetry: () => void;
  onClear: () => void;
}) {
  const loading = parts.loading || notes.loading || designers.loading;
  const failed = parts.error || notes.error || designers.error;
  const nothing =
    !loading &&
    !failed &&
    !parts.items.length &&
    !notes.items.length &&
    !designers.items.length &&
    !models.length;

  if (failed) {
    return <ErrorBox desc="搜索失败，请检查网络后重试。" onRetry={onRetry} />;
  }

  if (nothing) {
    return (
      <EmptyState
        text={`没有找到「${query}」相关结果`}
        action={
          <Button variant="soft" onClick={onClear}>
            清除筛选
          </Button>
        }
      />
    );
  }

  /* 综合：分组浏览，每组最多露前几条 + 查看更多 */
  if (tab === "all") {
    return (
      <div className="lm-search-page__groups">
        {designers.items.length ? (
          <section className="lm-search-page__section lm-search-page__section--designer">
            <SectionHeader title="设计师" extra={<button type="button" className="lm-search-page__more" onClick={() => onSeeMore("designers")}>查看更多 ›</button>} />
            <DesignerRow designer={designers.items[0]} />
            <DesignerStrip works={designerWorks[designers.items[0].id] ?? []} />
          </section>
        ) : null}

        {parts.items.length ? (
          <section className="lm-search-page__section lm-search-page__section--parts">
            <SectionHeader title="改件作品" extra={<PartCategoryFilter category={partCategory} onChange={onPartCategory} />} />
            <PartsGrid parts={parts.items.slice(0, 6)} />
          </section>
        ) : null}

        {notes.items.length ? (
          <section className="lm-search-page__section">
            <SectionHeader title="笔记" extra={<button type="button" className="lm-search-page__more" onClick={() => onSeeMore("notes")}>查看更多 ›</button>} />
            <div className="lm-grid-2col">
              {notes.items.slice(0, 2).map((post) => (
                <NoteCard key={post.id} post={post} />
              ))}
            </div>
          </section>
        ) : null}

        {models.length ? (
          <section className="lm-search-page__section">
            <SectionHeader title="模型" extra={<button type="button" className="lm-search-page__more" onClick={() => onSeeMore("models")}>查看更多 ›</button>} />
            <div className="lm-grid-2col">
              {models.slice(0, 2).map((model) => (
                <ModelCard key={model.id} model={model} />
              ))}
            </div>
          </section>
        ) : null}

        {loading ? (
          designers.loading ? <SkeletonRows count={2} /> : <SkeletonGrid count={2} ratio="4-5" />
        ) : null}
      </div>
    );
  }

  if (tab === "parts") {
    return (
      <div className="lm-search-page__groups">
        {parts.loading && !parts.items.length ? <SkeletonGrid count={4} ratio="4-5" /> : null}
        {parts.items.length ? <PartsGrid parts={parts.items} /> : null}
        {!parts.loading && !parts.error && !parts.items.length ? (
          <EmptyState text={`没有找到「${query}」相关的改件`} />
        ) : null}
        {!parts.loading && !parts.loadingMore && parts.items.length < parts.total ? (
          <Button variant="soft" block onClick={onLoadMoreParts}>
            加载更多（{parts.items.length}/{parts.total}）
          </Button>
        ) : null}
        {parts.loadingMore ? <p className="lm-meta">正在加载更多…</p> : null}
      </div>
    );
  }

  if (tab === "designers") {
    return (
      <div className="lm-search-page__designers">
        {designers.loading && !designers.items.length ? <SkeletonRows count={4} /> : null}
        {designers.items.map((designer) => (
          <DesignerRow key={designer.id} designer={designer} />
        ))}
        {!designers.loading && !designers.error && !designers.items.length ? (
          <EmptyState text={`没有找到「${query}」相关的设计师`} />
        ) : null}
      </div>
    );
  }

  if (tab === "notes") {
    return (
      <div className="lm-search-page__groups">
        {notes.loading && !notes.items.length ? <SkeletonGrid count={4} ratio="4-5" /> : null}
        {notes.items.length ? (
          <div className="lm-grid-2col">
            {notes.items.map((post) => (
              <NoteCard key={post.id} post={post} />
            ))}
          </div>
        ) : null}
        {!notes.loading && !notes.error && !notes.items.length ? (
          <EmptyState text={`没有找到「${query}」相关的笔记`} />
        ) : null}
        {!notes.loading && !notes.loadingMore && notes.items.length < notes.total ? (
          <Button variant="soft" block onClick={onLoadMoreNotes}>
            加载更多（{notes.items.length}/{notes.total}）
          </Button>
        ) : null}
        {notes.loadingMore ? <p className="lm-meta">正在加载更多…</p> : null}
      </div>
    );
  }

  /* models */
  return (
    <div className="lm-search-page__groups">
      {models.length ? (
        <div className="lm-grid-2col">
          {models.map((model) => (
            <ModelCard key={model.id} model={model} />
          ))}
        </div>
      ) : (
        <EmptyState text={`没有找到「${query}」相关模型`} />
      )}
    </div>
  );
}
