"use client";

/**
 * 实体收藏分区面板（搜索 + 状态筛选 + 排序 + 三布局切换 + 藏品网格/空态）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 * 布局切换不改变藏品数据（规范 §07.2）——切换只改 gridClass，
 *   偏好持久化在 useCabinetData 内完成。
 * v0.3.0 新增：顶部搜索框（名称/厂商/描述等关键词过滤）、
 *   右上角排序 chips（录入时间/入手价格，点选中字段翻转升/降序）。
 */
import ChipRow from "@/components/ui/Chips";
import Button from "@/components/ui/Button";
import { IconCabinet, IconGallery, IconGrid, IconRows } from "@/components/ui/Icons";
import SearchInput from "@/components/ui/SearchInput";
import { EmptyState } from "@/components/ui/States";
import OwnedModelCard from "@/features/cabinet/OwnedModelCard";
import { cabinetLayouts, cabinetSorts, cabinetStatusFilters } from "@/lib/config";
import type {
  CabinetLayout,
  CabinetSortDir,
  CabinetSortKey,
  CabinetStatus,
  OwnedModel,
} from "@/lib/types";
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
  /** 搜索词（名称/厂商/描述等关键词过滤，空态文案随其细分） */
  query: string;
  onQuery: (q: string) => void;
  sortKey: CabinetSortKey;
  sortDir: CabinetSortDir;
  onSort: (key: CabinetSortKey) => void;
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
  query,
  onQuery,
  sortKey,
  sortDir,
  onSort,
  layout,
  onChangeLayout,
  gridClass,
  onOpenDetail,
  onOpenAdd,
}: PhysicalSectionProps) {
  return (
    <div className="lm-col" style={{ gap: 12 }}>
      {/* 搜索：按名称 / 厂商 / 描述备注等关键词就地过滤展柜藏品 */}
      <SearchInput
        value={query}
        onChange={onQuery}
        placeholder="搜索藏品名称、厂商、描述…"
        ariaLabel="搜索藏品"
      />
      <div className="lm-row--between">
        <ChipRow
          items={cabinetStatusFilters.map((f) => ({ key: f.key, label: f.label }))}
          activeKey={statusFilter}
          onChange={(k) => onStatusFilter(k as CabinetStatus | "all")}
          ariaLabel="藏品状态筛选"
          style={{ flex: 1, minWidth: 0 }}
        />
        {/* 右上角：录入时间 / 入手价格排序（点选中字段翻转升/降序，箭头双重表达） */}
        <div className="lm-row" style={{ gap: 6, flex: "none" }} role="group" aria-label="排序方式">
          {cabinetSorts.map((s) => {
            const active = sortKey === s.key;
            return (
              <button
                key={s.key}
                type="button"
                className={cn("lm-chip", active && "lm-chip--active")}
                aria-pressed={active}
                title={
                  active
                    ? `${s.label} ${sortDir === "asc" ? "升序" : "降序"}，点击翻转`
                    : `按${s.label}排序`
                }
                onClick={() => onSort(s.key)}
              >
                {s.label}
                {active ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
              </button>
            );
          })}
        </div>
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
      {/* ---- 空态：区分"展柜全空（给行动入口）"、"搜索无结果"与"筛选后为空（仅提示）" ---- */}
      {filteredModels.length === 0 ? (
        <EmptyState
          icon={<IconCabinet size={40} strokeWidth={1.5} />}
          text={
            query.trim()
              ? "没有找到匹配的藏品，换个关键词试试"
              : modelsCount === 0
                ? "手机拍照即可入库，添加你的第一件藏品"
                : "该状态下暂无藏品"
          }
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
