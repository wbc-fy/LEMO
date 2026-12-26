"use client";

import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import { useTileActions } from "./TileActions";
import GalleryTile from "./GalleryTile";
import s from "./gallery.module.css";
import Button from "@/components/ui/Button";
import { IconCabinet } from "@/components/ui/Icons";
import { EmptyState, ErrorBox } from "@/components/ui/States";
import type { OwnedModel } from "@/lib/types";
import type { CabinetDataApi } from "./useCabinetData";
import { emptyFilters } from "./browse";

interface PhysicalSectionProps {
  captureLayout: Ref<() => void>;
  data: CabinetDataApi;
  featured: string[];
  onAddPhoto?: (model: OwnedModel) => void;
  mode: "own" | "public";
  onOpenDetail: (model: OwnedModel) => void;
  onOpenAdd: () => void;
}

export default function PhysicalSection({
  captureLayout, data, featured, onAddPhoto, mode, onOpenDetail, onOpenAdd,
}: PhysicalSectionProps) {
  const { filteredModels, layout, totalBoxes, refreshing } = data;
  const { bind, menu } = useTileActions(data, mode === "own" && data.section === "physical");
  const grid = useRef<HTMLDivElement>(null);
  const previous = useRef(new Map<Element, DOMRect>());
  // 布局切换前记录可见卡片，切换后将第一张保留在原高度。
  // 只在用户切换列数前量取。卸载、筛选或切页时不触发同步布局。
  useImperativeHandle(captureLayout, () => () => {
    const node = grid.current;
    const before = previous.current;
    before.clear();
    if (!node || !node.offsetWidth) return;
    const tools = node.parentElement?.parentElement?.querySelector("[data-browse]");
    const edge = tools?.getBoundingClientRect().bottom ?? 0;
    // 网格按行排列，同一行等高。先定位第一行，再只读取可见卡片。
    const tiles = node.children;
    let low = 0, high = tiles.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (tiles[mid].getBoundingClientRect().bottom <= edge) low = mid + 1;
      else high = mid;
    }
    const bottom = window.innerHeight;
    for (let i = low; i < tiles.length; i++) {
      const rect = tiles[i].getBoundingClientRect();
      if (rect.top >= bottom) break;
      if (rect.width) before.set(tiles[i], rect);
    }
  }, []);
  useLayoutEffect(() => {
    const node = grid.current;
    const before = previous.current;
    if (!node || !before.size) return before.clear();
    const tools = node.parentElement?.parentElement?.querySelector("[data-browse]");
    const anchor = before.keys().next().value;
    if (anchor && node.contains(anchor) && node.offsetWidth) {
      const delta = anchor.getBoundingClientRect().top - before.get(anchor)!.top;
      if (node.getBoundingClientRect().top < (tools?.getBoundingClientRect().bottom ?? 0)) window.scrollBy(0, delta);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const positions = Array.from(before, ([el, rect]) => ({ el, rect, now: el.getBoundingClientRect() }));
        positions.forEach(({ el, rect, now }) => {
          if (!now.width) return;
          const transform = `translate(${rect.x - now.x}px,${rect.y - now.y}px) scale(${rect.width / now.width})`;
          el.animate([{ transform, transformOrigin: "top left" }, { transform: "none", transformOrigin: "top left" }],
            { duration: 250, easing: "ease-out" });
        });
      }
    }
    before.clear();
  }, [layout]);

  if (refreshing) return <p role="status">正在加载藏品…</p>;
  if (data.queryFailed) return <ErrorBox desc="藏品加载失败，请重试" onRetry={data.retryQuery} />;
  if (!filteredModels.length) {
    if (!totalBoxes && mode === "own") return null;
    return (
      <EmptyState
        icon={<IconCabinet size={40} strokeWidth={1.5} />}
        text={totalBoxes ? "没有符合条件的藏品" : mode === "own" ? "拍照即可入库" : "TA 的展柜还没有藏品"}
        action={totalBoxes ? (
          <Button variant="soft" onClick={() => { data.setFilters(emptyFilters); data.setQuery(""); }}>
            清除搜索和筛选
          </Button>
        ) : mode === "own" ? <Button onClick={onOpenAdd}>添加第一件藏品</Button> : undefined}
      />
    );
  }
  return (
    <>
      <div ref={grid} className={s.wall} data-layout={layout}>
        {filteredModels.map(model => (
          <GalleryTile key={model.id} model={model} featured={featured.includes(model.id)}
            pinned={data.pinned.has(model.id)} menuProps={bind(model)}
            onDetail={onOpenDetail} onAddPhoto={onAddPhoto} />
        ))}
      </div>
      {menu}
    </>
  );
}
