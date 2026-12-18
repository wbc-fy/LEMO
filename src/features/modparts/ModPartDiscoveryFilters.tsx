"use client";

import { sourceLabels, type PartSource } from "./partSource";
import { useEffect, useRef, useState } from "react";
import { savesSearches } from "@/lib/searchPrivacy";
import Link from "next/link";
import { certifiedDesignersUrl } from "@/lib/kitMarket";
import { Seal } from "./DesignerBadges";
import SearchInput from "@/components/ui/SearchInput";
import ModPartDiscoveryFilterSheet from "@/features/modparts/ModPartDiscoveryFilterSheet";
import ModPartSearchHistory from "@/features/modparts/ModPartSearchHistory";
import type { DiscoveryKind } from "@/features/modparts/useModPartDiscovery";
import { DISCOVERY_KINDS } from "@/features/modparts/useModPartDiscovery";
import ModPartDiscoverySort from "@/features/modparts/ModPartDiscoverySort";
import {
  addModPartSearchHistory,
  clearModPartSearchHistory,
  readModPartSearchHistory,
  removeModPartSearchHistory,
  writeModPartSearchHistory,
} from "@/features/modparts/modPartSearchHistoryStore";
import type { ModPartSort } from "@/lib/api";

export default function ModPartDiscoveryFilters({
  searchOpen,
  onSearchBlur,
  selector,
  discovery,
  keyword,
  onKeyword,
  kind,
  onKind,
  source,
  onSource,
  sort,
  onSort,
  categories,
  onCategories,
}: {
  searchOpen: boolean;
  onSearchBlur: () => void;
  selector: React.ReactNode;
  discovery: string;
  keyword: string;
  onKeyword: (value: string) => void;
  kind: DiscoveryKind;
  source: PartSource;
  onSource: (value: PartSource) => void;
  onKind: (value: DiscoveryKind) => void;
  sort: ModPartSort;
  onSort: (value: ModPartSort) => void;
  /** 已生效品类（不含「全部」）；空数组 = 全部品类 */
  categories: string[];
  onCategories: (next: string[]) => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const selected = kind === "all" ? [...categories] : [DISCOVERY_KINDS.find(item => item.key === kind)?.label, ...categories];
  if (source !== "all") selected.push(sourceLabels[source]);
  const showWorksFilters = kind !== "designers";

  /* 挂载后再读：首帧服务端没有 localStorage（也不要为它读一次），面板本来也不展开 */
  useEffect(() => {
    if (searchOpen) setHistory(savesSearches() ? readModPartSearchHistory() : []);
  }, [searchOpen]);

  /* 历史面板的展示时机：输入框聚焦 + 关键词为空 + 有历史 + 不在抽屉里。
     空历史不渲染面板（组件本身也返回 null），首次进页不聚焦就不会弹。 */
  const showHistory = showWorksFilters && historyOpen && keyword.trim() === "" && history.length > 0 && !sheetOpen;

  const commitKeyword = (value: string) => {
    const word = value.trim();
    setHistoryOpen(false);
    if (!word || !savesSearches()) return;
    const next = addModPartSearchHistory(history, word);
    if (next === history) return;
    setHistory(next);
    writeModPartSearchHistory(next);
  };

  const pickHistory = (word: string) => {
    if (!savesSearches()) return setHistory([]);
    /* 复用现有搜索机制：只回传关键词，查询仍走容器的防抖 + 服务端筛选 */
    onKeyword(word);
    const next = addModPartSearchHistory(history, word);
    setHistory(next);
    writeModPartSearchHistory(next);
    setHistoryOpen(false);
  };

  const removeHistory = (word: string) => {
    if (!savesSearches()) return setHistory([]);
    const next = removeModPartSearchHistory(history, word);
    setHistory(next);
    writeModPartSearchHistory(next);
    if (!next.length) setHistoryOpen(false);
  };

  const clearHistory = () => {
    clearModPartSearchHistory();
    setHistory([]);
    setHistoryOpen(false);
  };

  return (
    <>
      {searchOpen && <div
        className="lm-discovery__searchwrap"
        onFocusCapture={() => setHistoryOpen(true)}
        onBlurCapture={(e) => {
          /* 焦点仍在搜索框/历史面板内（含点面板按钮）时保持展开；离开整块才收起 */
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setHistoryOpen(false);
            onSearchBlur();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && historyOpen) {
            setHistoryOpen(false);
            (e.target as HTMLElement).blur();
          }
        }}
      >
        <SearchInput
          autoFocus={!keyword}
          value={keyword}
          onChange={onKeyword}
          onSubmit={commitKeyword}
          placeholder="搜索改件、设计师、模型"
          ariaLabel="搜索改件作品"
          className="lm-discovery__search"
        />
        {showHistory ? (
          <ModPartSearchHistory
            items={history}
            onPick={pickHistory}
            onRemove={removeHistory}
            onClear={clearHistory}
          />
        ) : null}
      </div>}
      <div className="lm-discovery__sortrow">
        {showWorksFilters ? <>
          <ModPartDiscoverySort sort={sort} onSort={onSort} />
          <button type="button" className="lm-discovery__filter-open"
            ref={filterButton}
            aria-haspopup="dialog" aria-expanded={sheetOpen}
            aria-label={selected.length ? "筛选，" + selected.join("、") : "筛选"}
            onClick={() => { setHistoryOpen(false); setSheetOpen(true); }}>
            筛选
            {selected.length > 0 && <span className="lm-discovery__filter-count">{selected.length}</span>}
          </button>
        </> : <>
          <strong className="lm-meta">设计师</strong>
          <button type="button" className="lm-discovery__return" onClick={() => onKind("all")}>返回作品</button>
        </>}
        <Link className="lm-discovery__certified" prefetch={false}
          href={certifiedDesignersUrl(discovery)}>
          <Seal size={17} />认证设计师
        </Link>
        {showWorksFilters && selector}
      </div>
      <ModPartDiscoveryFilterSheet
        returnFocus={() => filterButton.current?.focus({ preventScroll: true })}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        kind={kind}
        source={source}
        applied={categories}
        onConfirm={(nextKind, nextCategories, nextSource) => {
          if (nextSource !== source) onSource(nextSource);
          if (nextKind !== kind) onKind(nextKind);
          if (nextCategories.length !== categories.length || nextCategories.some((value, i) => value !== categories[i])) onCategories(nextCategories);
        }}
      />
    </>
  );
}
