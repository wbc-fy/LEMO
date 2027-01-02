"use client";
import { pocketBuild } from "@/lib/pocketBuild";
import { capabilities } from "@/lib/edition/capabilities";
import { toolSearch } from "@lemo/auth/navigation";

/**
 * 指南 02 搜索分区 tab：综合 / 改件 / 用户 / 笔记 / 模型。
 * 五个 tab 等分页面宽度（与 03 改件发现的四等分同一套语言）。
 */
import type { SearchTab } from "@/features/search/searchUtils";
import { SEARCH_TABS } from "@/features/search/searchUtils";

export default function SearchTabs({
  tab,
  onChange,
}: {
  tab: SearchTab;
  onChange: (next: SearchTab) => void;
}) {
  return (
    <div className="lm-search-page__tabs" role="tablist" aria-label="搜索范围">
      {SEARCH_TABS.filter(item => pocketBuild ? item.key === "models" : capabilities.communitySearch || toolSearch(item.key)).map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={tab === item.key}
          className={tab === item.key ? "lm-search-page__tab lm-search-page__tab--active" : "lm-search-page__tab"}
          onClick={() => onChange(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
