"use client";

/**
 * 指南 03「改件发现」容器（/mod-parts 恢复独立页）
 *
 * 分层对齐既有页面（MessagesLoader / FollowLists 同构）：
 * - 本文件 = 容器：开关门控 + 数据 hook + 空/错/骨架分支
 * - ModPartDiscoveryFilters = 筛选区（搜索 / 类型文字 tab / 品类浅粉胶囊）
 * - ModPartDiscoveryList = 作品网格 + 加载更多
 * - useModPartDiscovery = 服务端分页、竞态、返回保持（含纯函数快照解析）
 *
 * 口径：
 * - 3D 体验用 `canPreviewModPart` 同一判据（列表说有、点进去没有 = 不合格）；
 *   图文展示 = 没有模型文件（加工中的件不进图文，避免误标可下载）
 * - 列表不请求 GLB：卡片只吃效果图（模型文件只在详情页/体验浮层按需加载）
 * - 指南 03 的「设计师」入口属于指南 04 的独立索引页；本页先不做假入口
 */
import Button from "@/components/ui/Button";
import { EmptyState, SkeletonGrid } from "@/components/ui/States";
import ModPartDiscoveryFilters from "@/features/modparts/ModPartDiscoveryFilters";
import ModPartDiscoveryList from "@/features/modparts/ModPartDiscoveryList";
import { useModPartDiscovery } from "@/features/modparts/useModPartDiscovery";
import { featureFlags } from "@/lib/config";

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

  const hasFilters = kind !== "all" || category !== "" || keyword.trim() !== "";
  const emptyText = hasFilters ? "没有符合条件的改件" : "还没有公开的改件作品";
  const firstLoad = loading && !items.length && !error;

  return (
    <div className="lm-discovery">
      <ModPartDiscoveryFilters
        keyword={keyword}
        onKeyword={setKeyword}
        kind={kind}
        onKind={setKind}
        category={category}
        onCategory={setCategory}
      />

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
        <ModPartDiscoveryList
          items={items}
          total={total}
          loading={loading}
          hasMore={hasMore}
          onLoadMore={loadMore}
          onNavigate={freezeScroll}
        />
      ) : null}
    </div>
  );
}
