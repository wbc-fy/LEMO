"use client";

/**
 * 指南 03「改件发现」列表（/mod-parts 恢复独立页）
 *
 * - 搜索 + 三档作品类型（全部作品 / 3D 体验 / 图文展示）互斥，可叠加品类
 * - 3D 体验用 `canPreviewModPart` 同一判据（列表说有、点进去没有 = 不合格）；
 *   图文展示 = 没有模型文件（加工中的件不进图文，避免误标可下载）
 * - 服务端分页（listModPartsPage）+ 数据/返回保持抽在 useModPartDiscovery
 * - 列表不请求 GLB：卡片只吃效果图（模型文件只在详情页/体验浮层按需加载）
 * - 指南 03 的「设计师」入口属于指南 04 的独立索引页；本页先不做假入口
 */
import Button from "@/components/ui/Button";
import SearchInput from "@/components/ui/SearchInput";
import { EmptyState, SkeletonGrid } from "@/components/ui/States";
import ModPartCard from "@/features/modparts/ModPartCard";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import { featureFlags } from "@/lib/config";
import type { ModPart } from "@/lib/types";
import {
  DISCOVERY_CATEGORIES,
  DISCOVERY_KINDS,
  useModPartDiscovery,
} from "@/features/modparts/useModPartDiscovery";

export default function ModPartDiscovery() {
  const {
    kind,
    setKind,
    category,
    setCategory,
    keyword,
    setKeyword,
    items,
    total,
    loading,
    error,
    hasMore,
    loadMore,
    retry,
    clearFilters,
    freezeScroll,
  } = useModPartDiscovery();

  if (!featureFlags.modPartsIndex) {
    return <EmptyState text="改件索引暂未开放。" />;
  }

  const typeLabel = (part: ModPart) => (canPreviewModPart(part) ? "3D 体验" : "图文展示");
  const hasFilters = kind !== "all" || category !== "" || keyword.trim() !== "";
  const emptyText = hasFilters ? "没有符合条件的改件" : "还没有公开的改件作品";
  const firstLoad = loading && !items.length && !error;

  return (
    <div className="lm-discovery">
      <SearchInput
        value={keyword}
        onChange={setKeyword}
        placeholder="搜索改件、设计师、模型"
        ariaLabel="搜索改件作品"
      />
      {/* 类型筛选：文字 tab + 选中红下划线（对齐指南 03 概念图，不用深色胶囊） */}
      <div className="lm-discovery__tabs" role="tablist" aria-label="作品类型：全部作品 / 3D 体验 / 图文展示">
        {DISCOVERY_KINDS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={kind === item.key}
            className={kind === item.key ? "lm-discovery__tab lm-discovery__tab--active" : "lm-discovery__tab"}
            onClick={() => setKind(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {/* 品类：浅粉胶囊横滑，选中红字浅红底 */}
      <div className="lm-discovery__cats" role="group" aria-label="改件品类">
        {DISCOVERY_CATEGORIES.map((item) => (
          <button
            key={item.key || "@all"}
            type="button"
            aria-pressed={category === item.key}
            className={category === item.key ? "lm-discovery__cat lm-discovery__cat--active" : "lm-discovery__cat"}
            onClick={() => setCategory(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="lm-discovery__error" role="alert">
          <span className="lm-meta">{error}</span>
          <Button variant="soft" onClick={retry}>
            重试
          </Button>
        </div>
      ) : null}

      {firstLoad ? <SkeletonGrid count={4} ratio="4-5" /> : null}

      {!loading && !items.length && !error ? (
        <EmptyState
          text={emptyText}
          action={
            hasFilters ? (
              <Button variant="soft" onClick={clearFilters}>
                清除筛选
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {items.length ? (
        <>
          <div
            className="lm-grid-2col"
            onClickCapture={(e) => {
              if ((e.target as Element).closest("a")) freezeScroll();
            }}
          >
            {items.map((part) => (
              <ModPartCard key={part.id} part={part} typeLabel={typeLabel(part)} showLikeCount />
            ))}
          </div>
          {loading ? (
            <p className="lm-discovery__loading" role="status">
              加载中…
            </p>
          ) : null}
          {!loading && hasMore ? (
            <Button variant="soft" block onClick={loadMore}>
              加载更多（{items.length}/{total}）
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
