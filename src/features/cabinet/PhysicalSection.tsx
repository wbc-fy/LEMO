"use client";

import { useLayoutEffect, useRef } from "react";
import GalleryTile from "./GalleryTile";
import s from "./gallery.module.css";
import Button from "@/components/ui/Button";
import { IconCabinet } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import OwnedModelCard from "./OwnedModelCard";
import type { OwnedModel } from "@/lib/types";
import type { CabinetDataApi } from "./useCabinetData";
import { emptyFilters } from "./browse";

interface PhysicalSectionProps {
  data: CabinetDataApi;
  featured: string[];
  onAddPhoto?: (model: OwnedModel) => void;
  mode: "own" | "public";
  onOpenDetail: (model: OwnedModel) => void;
  onOpenAdd: () => void;
  manage: boolean;
}

export default function PhysicalSection({
  data, featured, onAddPhoto, mode, onOpenDetail, onOpenAdd, manage,
}: PhysicalSectionProps) {
  const { filteredModels, layout, totalBoxes, refreshing } = data;
  const grid = useRef<HTMLDivElement>(null);
  const previous = useRef(new Map<Element, DOMRect>());
  // 布局切换前记录可见卡片，切换后将第一张保留在原高度。
  useLayoutEffect(() => {
    const node = grid.current;
    if (!node) return;
    const before = previous.current;
    const tools = node.parentElement?.parentElement?.querySelector("[data-browse]");
    const anchor = before.keys().next().value;
    if (anchor && node.contains(anchor) && node.offsetWidth) {
      const delta = anchor.getBoundingClientRect().top - before.get(anchor)!.top;
      if (node.getBoundingClientRect().top < (tools?.getBoundingClientRect().bottom ?? 0)) window.scrollBy(0, delta);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        before.forEach((rect, el) => {
          const now = el.getBoundingClientRect();
          const transform = `translate(${rect.x - now.x}px,${rect.y - now.y}px) scale(${rect.width / now.width})`;
          el.animate([{ transform, transformOrigin: "top left" }, { transform: "none", transformOrigin: "top left" }],
            { duration: 250, easing: "ease-out" });
        });
      }
    }
    before.clear();
    return () => {
      const edge = tools?.getBoundingClientRect().bottom ?? 0;
      for (const child of node.children) {
        const rect = child.getBoundingClientRect();
        if (rect.width && rect.bottom > edge && rect.top < window.innerHeight) before.set(child, rect);
      }
    };
  }, [layout, !!filteredModels.length, manage]);

  if (refreshing) return <p role="status">正在加载藏品…</p>;
  if (!filteredModels.length) {
    if (!manage && !totalBoxes && mode === "own") return null;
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
    <div ref={grid} className={manage ? data.gridClass : s.wall} data-layout={layout}>
      {filteredModels.map(model => manage ? (
        <OwnedModelCard key={model.id} model={model} compact={layout === "compact"} onClick={() => onOpenDetail(model)} />
      ) : (
        <GalleryTile key={model.id} model={model} featured={featured.includes(model.id)}
          onDetail={onOpenDetail} onAddPhoto={onAddPhoto} />
      ))}
    </div>
  );
}
