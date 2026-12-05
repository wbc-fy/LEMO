"use client";

/**
 * 指南 02「改件作品」分组头右侧的「筛选 ⌄」（概念图）。
 * 展开后是品类胶囊行；选择只作用于改件结果，清空即回到全部。
 */
import { useState } from "react";
import { DISCOVERY_CATEGORIES } from "@/features/modparts/useModPartDiscovery";

export default function PartCategoryFilter({
  category,
  onChange,
}: {
  category: string;
  onChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const active = DISCOVERY_CATEGORIES.find((c) => c.key === category);

  return (
    <div className="lm-search-page__partfilter">
      <button
        type="button"
        className="lm-search-page__more lm-search-page__partfilter-btn"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {category ? active?.label ?? "筛选" : "筛选"} <span aria-hidden>⌄</span>
      </button>
      {open ? (
        <div className="lm-search-page__partfilter-panel" role="group" aria-label="改件品类筛选">
          {DISCOVERY_CATEGORIES.map((item) => (
            <button
              key={item.key || "@all"}
              type="button"
              aria-pressed={category === item.key}
              className={
                category === item.key
                  ? "lm-search-page__partfilter-chip lm-search-page__partfilter-chip--active"
                  : "lm-search-page__partfilter-chip"
              }
              onClick={() => {
                onChange(item.key);
                setOpen(false);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
