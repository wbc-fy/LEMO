"use client";

/**
 * 指南 03 筛选区：搜索 + 类型文字 tab（红下划线）+ 排序栏与筛选入口（Batch 02A/02B）
 * + 已生效条件（可单独移除）+ 品类快捷胶囊 + 筛选抽屉。
 * 纯展示 + 回调，数据状态由容器（ModPartDiscovery）持有。
 *
 * Batch 02B：
 * - 横向品类胶囊 = **快捷入口**，与抽屉共享同一个已生效状态（点一下加入/移除，不另开一套结果）；
 * - 「筛选」入口在排序栏右侧，显示已选品类数量；抽屉内草稿确认后才提交；
 * - 已生效品类在页面以可移除胶囊展示，便于一眼看清"当前筛了什么"。
 */
import { useState } from "react";
import SearchInput from "@/components/ui/SearchInput";
import ModPartDiscoveryFilterSheet from "@/features/modparts/ModPartDiscoveryFilterSheet";
import type { DiscoveryKind } from "@/features/modparts/useModPartDiscovery";
import { DISCOVERY_CATEGORIES, DISCOVERY_KINDS } from "@/features/modparts/useModPartDiscovery";
import ModPartDiscoverySort from "@/features/modparts/ModPartDiscoverySort";
import type { ModPartSort } from "@/lib/api";

export default function ModPartDiscoveryFilters({
  keyword,
  onKeyword,
  kind,
  onKind,
  sort,
  onSort,
  categories,
  onCategories,
}: {
  keyword: string;
  onKeyword: (value: string) => void;
  kind: DiscoveryKind;
  onKind: (value: DiscoveryKind) => void;
  sort: ModPartSort;
  onSort: (value: ModPartSort) => void;
  /** 已生效品类（不含「全部」）；空数组 = 全部品类 */
  categories: string[];
  onCategories: (next: string[]) => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const selectedCount = categories.length;
  const showWorksFilters = kind !== "designers";

  const toggleQuickCategory = (key: string) => {
    if (!key) {
      onCategories([]);
      return;
    }
    onCategories(categories.includes(key) ? categories.filter((item) => item !== key) : [...categories, key]);
  };

  return (
    <>
      <SearchInput
        value={keyword}
        onChange={onKeyword}
        placeholder="搜索改件、设计师、模型"
        ariaLabel="搜索改件作品"
        className="lm-discovery__search"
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
            onClick={() => onKind(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {/* 排序 + 筛选入口：一级类型与品类之间（Batch 02A/02B）；设计师 tab 不展示作品筛选 */}
      {showWorksFilters ? (
        <div className="lm-discovery__sortrow">
          <ModPartDiscoverySort sort={sort} onSort={onSort} />
          <button
            type="button"
            className="lm-discovery__filter-open"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}
          >
            筛选
            {selectedCount > 0 ? (
              <span className="lm-discovery__filter-count" aria-label={`已选 ${selectedCount} 个品类`}>
                {selectedCount}
              </span>
            ) : null}
          </button>
        </div>
      ) : null}
      {/* 已生效条件：单独移除（只影响品类维度） */}
      {showWorksFilters && selectedCount > 0 ? (
        <div className="lm-discovery__applied" role="group" aria-label="已生效的筛选条件">
          {categories.map((key) => (
            <button
              key={key}
              type="button"
              className="lm-discovery__applied-chip"
              aria-label={`移除筛选：${key}`}
              onClick={() => onCategories(categories.filter((item) => item !== key))}
            >
              {key}
              <span aria-hidden>×</span>
            </button>
          ))}
        </div>
      ) : null}
      {/* 品类快捷胶囊：与抽屉共享同一份已生效状态（点一下加入/移除） */}
      {showWorksFilters ? (
        <div className="lm-discovery__cats" role="group" aria-label="改件品类（快捷筛选）">
          {DISCOVERY_CATEGORIES.map((item) => {
            const active = item.key ? categories.includes(item.key) : selectedCount === 0;
            return (
              <button
                key={item.key || "@all"}
                type="button"
                aria-pressed={active}
                className={active ? "lm-discovery__cat lm-discovery__cat--active" : "lm-discovery__cat"}
                onClick={() => toggleQuickCategory(item.key)}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      ) : null}
      {showWorksFilters ? (
        <ModPartDiscoveryFilterSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          applied={categories}
          onConfirm={onCategories}
        />
      ) : null}
    </>
  );
}
