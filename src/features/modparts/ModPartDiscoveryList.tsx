"use client";

/**
 * 指南 03 作品网格：卡片 + 加载更多（展示层）。
 * 类型标签与点赞数按概念图放在作者行；点击卡片前冻结滚动位由容器传入。
 */
import Button from "@/components/ui/Button";
import ModPartCard from "@/features/modparts/ModPartCard";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import type { ModPart } from "@/lib/types";

export default function ModPartDiscoveryList({
  items,
  total,
  loading,
  hasMore,
  onLoadMore,
  onNavigate,
}: {
  items: ModPart[];
  total: number;
  loading: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  /** 点卡片前的滚动位冻结（返回保持用） */
  onNavigate: () => void;
}) {
  const typeLabel = (part: ModPart) => (canPreviewModPart(part) ? "3D 体验" : "图文展示");

  return (
    <>
      <div
        className="lm-grid-2col"
        onClickCapture={(e) => {
          if ((e.target as Element).closest("a")) onNavigate();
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
        <Button variant="soft" block onClick={onLoadMore}>
          加载更多（{items.length}/{total}）
        </Button>
      ) : null}
    </>
  );
}
