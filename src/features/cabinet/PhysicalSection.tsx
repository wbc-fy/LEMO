"use client";

/**
 * 实体收藏分区面板（状态筛选 + 排序 + 两布局切换 + 点击展开搜索 + 藏品网格/空态）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 * 布局切换不改变藏品数据（规范 §07.2）——切换只改 gridClass，
 *   偏好持久化在 useCabinetData 内完成。
 * 工具条形态（2026-10-22 收口）：筛选 chips 独占一行，其下一行放三枚控件
 *   —— 搜索开关（点开才出输入框）/ 排序单 chip 四态循环 / 布局单 chip 两态互切。
 */
import { useState } from "react";
import Cover from "@/components/ui/Cover";
import s from "./gallery.module.css";
import ChipRow from "@/components/ui/Chips";
import Button from "@/components/ui/Button";
import { IconCabinet, IconGallery, IconGrid, IconRows, IconSearch } from "@/components/ui/Icons";
import SearchInput from "@/components/ui/SearchInput";
import { EmptyState } from "@/components/ui/States";
import OwnedModelCard from "@/features/cabinet/OwnedModelCard";
import { cabinetStatusMeta, cabinetLayouts, cabinetSorts, cabinetStatusFilters } from "@/lib/config";
import type {
  CabinetLayout,
  CabinetSortDir,
  CabinetSortKey,
  CabinetStatus,
  OwnedModel,
} from "@/lib/types";

/** 布局切换按钮的图标映射（SVG 线性图标，替代文本符号） */
const LAYOUT_ICONS: Record<string, typeof IconGrid> = {
  gallery: IconGallery,
  rows: IconRows,
};

interface PhysicalSectionProps {
  filteredModels: OwnedModel[];
  /** 未筛选前的藏品总数（区分"空展柜"与"该状态无藏品"两种空态文案） */
  modelsCount: number;
  mode: "own" | "public";
  statusFilter: CabinetStatus | "all";
  onStatusFilter: (key: CabinetStatus | "all") => void;
  /** 搜索词（名称/厂商/描述等关键词过滤，空态文案随其细分） */
  query: string;
  onQuery: (q: string) => void;
  sortKey: CabinetSortKey;
  sortDir: CabinetSortDir;
  /** 单枚排序 chip：四态循环（时间↓→时间↑→价格↓→价格↑） */
  onCycleSort: () => void;
  layout: CabinetLayout;
  onChangeLayout: (key: string) => void;
  gridClass: string;
  onOpenDetail: (model: OwnedModel) => void;
  onOpenAdd: () => void;
  /** 展示/管理（指南 08）：false = 纯陈列，隐藏筛选/排序/布局/搜索（自己的展柜默认展示态） */
  manage?: boolean;
}

export default function PhysicalSection({
  filteredModels,
  modelsCount,
  mode,
  statusFilter,
  onStatusFilter,
  query,
  onQuery,
  sortKey,
  sortDir,
  onCycleSort,
  layout,
  onChangeLayout,
  gridClass,
  onOpenDetail,
  onOpenAdd,
  manage = true,
}: PhysicalSectionProps) {
  const [searchOpen, setSearchOpen] = useState(() => query.trim() !== "");
  if (!manage && filteredModels.length) {
    // 有照片的作品优先陈列，每组延续原有次序。管理模式仍保留全部排序与紧凑布局。
    const hasPhoto = (m: OwnedModel) => Boolean(m.cover.url || m.photos?.length);
    const wall = [...filteredModels].sort((a,b)=>Number(hasPhoto(b))-Number(hasPhoto(a)));
    return <div className={s.wall}>{wall.map(m=>(
      <button type="button" className={s.tile} key={m.id} onClick={()=>onOpenDetail(m)} aria-label={"藏品 "+m.modelName}>
        <div className={s.frame}>
          <Cover cover={m.cover.url ? m.cover : {...m.cover,url:m.photos?.[0]?.url}} ratio="4-3" artSize={54}/>
          <span>{cabinetStatusMeta[m.status]?.label}{m.boxes>1?" ×"+m.boxes:""}</span>
        </div>
        <strong>{m.modelName}</strong>
        <small>{[m.brand,m.addedAt?.slice(0,10).replaceAll("-",".")].filter(Boolean).join("　·　")}</small>
      </button>
    ))}</div>;
  }
  if (!manage && !modelsCount && mode==="own") return null;
  /* 搜索框「点击出现」：默认收起省一行，展开即聚焦；收起顺带清空关键词，
     不留一个看不见却仍在生效的筛选 */

  const toggleSearch = () => {
    if (searchOpen) onQuery("");
    setSearchOpen(!searchOpen);
  };
  /* 排序/布局各收成一枚 chip：控件上只显示"当前是哪档"，点击推进到下一档。
     布局用下标取模循环，配置将来加第三档也不会退化成"永远跳到第一个非当前项" */
  const sortMeta = cabinetSorts.find((s) => s.key === sortKey) ?? cabinetSorts[0];
  const layoutIdx = cabinetLayouts.findIndex((l) => l.key === layout);
  const layoutMeta = cabinetLayouts[layoutIdx < 0 ? 0 : layoutIdx];
  const nextLayout = cabinetLayouts[(layoutIdx + 1) % cabinetLayouts.length];
  const LayoutIcon = LAYOUT_ICONS[layoutMeta.icon] ?? IconGrid;
  const dirText = sortDir === "asc" ? "升序" : "降序";
  return (
    <div className="lm-col" style={{ gap: 12 }}>
      {manage ? (
      <div className="lm-row--between lm-chip-toolbar">
        <ChipRow
          items={cabinetStatusFilters.map((f) => ({ key: f.key, label: f.label }))}
          activeKey={statusFilter}
          onChange={(k) => onStatusFilter(k as CabinetStatus | "all")}
          ariaLabel="藏品状态筛选"
        />
        {/* 工具组（一行装完）：搜索开关 + 排序单 chip 四态循环 + 布局单 chip 两态互切。
            原先排序 2 枚 + 布局 2 枚摊成两行，窄屏还会把上面的筛选行挤扁 */}
        <div className="lm-row" style={{ gap: 6, flex: "none" }} role="group" aria-label="搜索与视图">
          <button
            type="button"
            className="lm-icon-btn"
            aria-label={searchOpen ? "收起搜索" : "搜索藏品"}
            aria-expanded={searchOpen}
            onClick={toggleSearch}
          >
            <IconSearch size={18} />
          </button>
          <button
            type="button"
            className="lm-chip"
            onClick={onCycleSort}
            title={`按${sortMeta.label}${dirText}，点击切换下一档`}
            aria-label={`排序：${sortMeta.label}${dirText}，点击切换下一档`}
          >
            {sortMeta.short} {sortDir === "asc" ? "↑" : "↓"}
          </button>
          <button
            type="button"
            className="lm-chip"
            onClick={() => onChangeLayout(nextLayout.key)}
            title={`当前布局：${layoutMeta.label}，点击切换到${nextLayout.label}`}
            aria-label={`布局：${layoutMeta.label}，点击切换到${nextLayout.label}`}
            style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
          >
            <LayoutIcon size={15} /> {layoutMeta.label}
          </button>
        </div>
      </div>
      ) : null}
      {manage && searchOpen ? (
        <SearchInput
          value={query}
          onChange={onQuery}
          placeholder="搜索藏品名称、厂商、描述…"
          ariaLabel="搜索藏品"
          autoFocus
        />
      ) : null}
      {/* ---- 空态：区分"展柜全空（给行动入口）"、"搜索无结果"与"筛选后为空（仅提示）" ---- */}
      {filteredModels.length === 0 ? (
        <EmptyState
          icon={<IconCabinet size={40} strokeWidth={1.5} />}
          text={
            query.trim()
              ? "没有找到匹配的藏品，换个关键词试试"
              : modelsCount === 0
                ? mode === "own"
                  ? "拍照即可入库"
                  : "TA 的展柜还没有藏品"
                : "该状态下暂无藏品"
          }
          action={
            modelsCount === 0 && mode === "own" ? (
              <Button onClick={onOpenAdd}>添加第一件藏品</Button>
            ) : undefined
          }
        />
      ) : (
        /* ---- 藏品网格：两布局共用 gridClass，紧凑模式卡片降密度 ---- */
        <div className={gridClass}>
          {filteredModels.map((m) => (
            <OwnedModelCard
              key={m.id}
              model={m}
              compact={layout === "compact"}
              onClick={() => onOpenDetail(m)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
