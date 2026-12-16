"use client";

/**
 * 指南 03 筛选区：搜索（含本地历史）+ 类型文字 tab（红下划线）+ 排序栏与筛选入口
 * + 品类快捷胶囊 + 筛选抽屉。纯展示 + 回调，数据状态由容器（ModPartDiscovery）持有。
 *
 * Batch 02B：
 * - 横向品类胶囊 = **快捷入口**，与抽屉共享同一个已生效状态（点一下加入/移除，不另开一套结果）；
 * - 「筛选」入口在排序栏右侧，显示已选品类数量；抽屉内草稿确认后才提交。
 *
 * Batch 02C：
 * - 角标降噪后，页面不再需要"已生效条件"与"快捷胶囊"两行展示同一批品类：
 *   合并成**一行**——已选胶囊本身就是可移除态（`lm-discovery__cat--active` +
 *   `lm-discovery__applied-chip` 兼容类），点一下即取消，另留「全部」一键清空。
 * - 搜索历史：只在输入框聚焦、关键词为空、且有历史时展开；只记录明确提交（回车/点历史），
 *   不记录每次输入；读写全部本地 localStorage，不上传。
 */
import { useEffect, useState } from "react";
import { savesSearches } from "@/lib/searchPrivacy";
import SearchInput from "@/components/ui/SearchInput";
import ModPartDiscoveryFilterSheet from "@/features/modparts/ModPartDiscoveryFilterSheet";
import ModPartSearchHistory from "@/features/modparts/ModPartSearchHistory";
import type { DiscoveryKind } from "@/features/modparts/useModPartDiscovery";
import { DISCOVERY_CATEGORIES, DISCOVERY_KINDS } from "@/features/modparts/useModPartDiscovery";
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
  selector,
  keyword,
  onKeyword,
  kind,
  onKind,
  sort,
  onSort,
  categories,
  onCategories,
}: {
  searchOpen: boolean;
  selector?: React.ReactNode;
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
  const [history, setHistory] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const selectedCount = categories.length;
  const showWorksFilters = kind !== "designers";

  /* 挂载后再读：首帧服务端没有 localStorage（也不要为它读一次），面板本来也不展开 */
  useEffect(() => {
    setHistory(savesSearches() ? readModPartSearchHistory() : []);
  }, []);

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

  const toggleQuickCategory = (key: string) => {
    if (!key) {
      onCategories([]);
      return;
    }
    onCategories(categories.includes(key) ? categories.filter((item) => item !== key) : [...categories, key]);
  };

  return (
    <>
      {searchOpen && <div
        className="lm-discovery__searchwrap"
        onFocusCapture={() => setHistoryOpen(true)}
        onBlurCapture={(e) => {
          /* 焦点仍在搜索框/历史面板内（含点面板按钮）时保持展开；离开整块才收起 */
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHistoryOpen(false);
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
          {selector}
          <button
            type="button"
            className="lm-discovery__filter-open"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => {
              setHistoryOpen(false);
              setSheetOpen(true);
            }}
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
      {/* 品类快捷胶囊：唯一的生效状态展示（Batch 02C 合并了旧的"已生效条件"行）。
          已选胶囊 = 可移除态（点一下取消），「全部」= 一键清空；胶囊形状保持不变。 */}
      {showWorksFilters ? (
        <div className="lm-discovery__cats" role="group" aria-label="改件品类（快捷筛选）">
          {DISCOVERY_CATEGORIES.map((item) => {
            const active = item.key ? categories.includes(item.key) : selectedCount === 0;
            const removable = Boolean(item.key) && active;
            return (
              <button
                key={item.key || "@all"}
                type="button"
                aria-pressed={active}
                aria-label={removable ? `移除筛选：${item.label}` : undefined}
                className={[
                  "lm-discovery__cat",
                  active ? "lm-discovery__cat--active" : "",
                  removable ? "lm-discovery__applied-chip" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => toggleQuickCategory(item.key)}
              >
                {item.label}
                {removable ? (
                  <span className="lm-discovery__cat-remove" aria-hidden>
                    ×
                  </span>
                ) : null}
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
