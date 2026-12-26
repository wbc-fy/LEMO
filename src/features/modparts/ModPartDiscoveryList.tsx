"use client";

/**
 * 指南 03 作品网格：卡片 + 加载更多（展示层）。
 * 点击卡片前冻结滚动位由容器传入。
 *
 * Batch 01（2026-12-08）：网格换成发现页专用 `.lm-discovery__grid`
 * （移动 2 列 / 8px 间距，封面上角标写类型、作者行写创作者与点赞），
 * 卡片走 `variant="discovery"`，其他页面的 ModPartCard 保持 default 不变。
 */
import { useLayoutEffect, useMemo, useRef } from "react";
import Button from "@/components/ui/Button";
import ModPartCard from "@/features/modparts/ModPartCard";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import MarketParts, { type Product } from "./MarketParts";
import { fitSummary } from "@/lib/kitMarket";
import type { Kit, ModPart } from "@/lib/types";

export default function ModPartDiscoveryList({
  catalog,
  owned,
  items,
  total,
  loading,
  hasMore,
  onLoadMore,
  onNavigate,
  market,
  limit,
}: {
  market: Product[] | null;
  limit: number;
  catalog: Map<string, Kit>;
  owned: Set<string>;
  items: ModPart[];
  total: number;
  loading: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  /** 点卡片前的滚动位冻结（返回保持用） */
  onNavigate: () => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const products = useMemo(() => market && <MarketParts listings={market.slice(0, limit)} />, [market, limit]);
  useLayoutEffect(() => {
    const node = grid.current;
    if (!node || !market || typeof ResizeObserver === "undefined") return;
    const cards = Array.from(node.children) as HTMLElement[];
    // 浏览器在绘制前提供边框盒高度。首批卡片无需同步强制布局，也不必重复测量。
    node.dataset.waterfall = "";
    const observer = new ResizeObserver(entries => {
      const style = getComputedStyle(node);
      const unit = parseFloat(style.gridAutoRows);
      const gap = parseFloat(style.getPropertyValue("--lemo-card-row-gap"));
      if (!unit || !Number.isFinite(gap)) return;
      const spans = entries.map(entry => {
        const card = entry.target as HTMLElement;
        const height = entry.borderBoxSize?.[0]?.blockSize ?? card.offsetHeight;
        return "span " + Math.ceil((Math.round(height) + gap) / unit);
      });
      entries.forEach(({ target }, i) => {
        const card = target as HTMLElement;
        if (card.style.gridRowEnd !== spans[i]) card.style.gridRowEnd = spans[i];
      });
    });
    cards.forEach(card => observer.observe(card, { box: "border-box" }));
    return () => {
      observer.disconnect();
      delete node.dataset.waterfall;
      cards.forEach(card => card.style.removeProperty("grid-row-end"));
    };
  }, [market, limit, items]);

  const typeLabel = (part: ModPart) => (canPreviewModPart(part) ? "3D 体验" : "图文展示");

  return (
    <>
      <div
        ref={grid}
        className="lm-discovery__grid"
        onClickCapture={(e) => {
          if ((e.target as Element).closest("a.lm-note")) onNavigate();
        }}
      >
        {items.map((part) => (
          <ModPartCard
            key={part.id}
            part={part}
            fit={fitSummary(part, catalog, owned)}
            typeLabel={typeLabel(part)}
            showLikeCount
            variant="discovery"
          />
        ))}
        {products}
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
