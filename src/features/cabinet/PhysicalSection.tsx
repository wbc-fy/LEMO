"use client";

/**
 * 实体收藏分区面板（状态筛选 + 三布局切换 + 藏品网格/空态）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 * 布局切换不改变藏品数据（规范 §07.2）——切换只改 gridClass，
 *   偏好持久化在 useCabinetData 内完成。
 */
import ChipRow from "@/components/ui/Chips";
import Button from "@/components/ui/Button";
import { IconCabinet, IconGallery, IconGrid, IconRows } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import OwnedModelCard from "@/features/cabinet/OwnedModelCard";
import { cabinetLayouts, cabinetStatusFilters } from "@/lib/config";
import type { CabinetLayout, CabinetStatus, OwnedModel } from "@/lib/types";
import { cn } from "@/lib/utils";

/** 布局切换按钮的图标映射（SVG 线性图标，替代文本符号） */
const LAYOUT_ICONS: Record<string, typeof IconGrid> = {
  grid: IconGrid,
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
  layout: CabinetLayout;
  onChangeLayout: (key: string) => void;
  gridClass: string;
  onOpenDetail: (model: OwnedModel) => void;
  onOpenAdd: () => void;
}

export default function PhysicalSection({
  filteredModels,
  modelsCount,
  mode,
  statusFilter,
  onStatusFilter,
  layout,
  onChangeLayout,
  gridClass,
  onOpenDetail,
  onOpenAdd,
}: PhysicalSectionProps) {
  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <div className="lm-row--between">
        <ChipRow
          items={cabinetStatusFilters.map((f) => ({ key: f.key, label: f.label }))}
          activeKey={statusFilter}
          onChange={(k) => onStatusFilter(k as CabinetStatus | "all")}
          ariaLabel="藏品状态筛选"
        />
      </div>
      {/* 布局切换：标准网格 / 精选画廊 / 紧凑陈列 */}
      <div className="lm-row" style={{ gap: 6 }}>
        {cabinetLayouts.map((l) => {
          const LayoutIcon = LAYOUT_ICONS[l.icon] ?? IconGrid;
          return (
            <button
              key={l.key}
              type="button"
              className={cn("lm-chip", layout === l.key && "lm-chip--active")}
              aria-pressed={layout === l.key}
              onClick={() => onChangeLayout(l.key)}
              style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
            >
              <LayoutIcon size={15} /> {l.label}
            </button>
          );
        })}
      </div>
      {/* ---- 空态：区分"展柜全空（给行动入口）"与"筛选后为空（仅提示）" ---- */}
      {filteredModels.length === 0 ? (
        <EmptyState
          icon={<IconCabinet size={40} strokeWidth={1.5} />}
          text={modelsCount === 0 ? "手机拍照即可入库，添加你的第一件藏品" : "该状态下暂无藏品"}
          action={
            modelsCount === 0 && mode === "own" ? (
              <Button onClick={onOpenAdd}>添加第一件藏品</Button>
            ) : undefined
          }
        />
      ) : (
        /* ---- 藏品网格：三布局共用 gridClass，紧凑模式卡片降密度 ---- */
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
