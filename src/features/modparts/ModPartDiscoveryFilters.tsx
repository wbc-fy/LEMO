"use client";

/**
 * 指南 03 筛选区：搜索 + 类型文字 tab（红下划线）+ 排序栏（Batch 02A）+ 品类浅粉胶囊。
 * 纯展示 + 回调，数据状态由容器（ModPartDiscovery）持有。
 */
import SearchInput from "@/components/ui/SearchInput";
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
  category,
  onCategory,
}: {
  keyword: string;
  onKeyword: (value: string) => void;
  kind: DiscoveryKind;
  onKind: (value: DiscoveryKind) => void;
  sort: ModPartSort;
  onSort: (value: ModPartSort) => void;
  category: string;
  onCategory: (value: string) => void;
}) {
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
      {/* 排序：一级类型与品类之间（Batch 02A）；设计师 tab 不展示作品排序 */}
      {kind !== "designers" ? <ModPartDiscoverySort sort={sort} onSort={onSort} /> : null}
      {/* 品类：浅粉胶囊横滑，选中红字浅红底；设计师 tab 不叠品类轴 */}
      {kind !== "designers" ? (
        <div className="lm-discovery__cats" role="group" aria-label="改件品类">
          {DISCOVERY_CATEGORIES.map((item) => (
            <button
              key={item.key || "@all"}
              type="button"
              aria-pressed={category === item.key}
              className={category === item.key ? "lm-discovery__cat lm-discovery__cat--active" : "lm-discovery__cat"}
              onClick={() => onCategory(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}
