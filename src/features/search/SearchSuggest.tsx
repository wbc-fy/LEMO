"use client";

/**
 * 搜索联想面板（/search 输入中浮出，照小红书 / 抖音 / B 站的搜索页）：
 * - 第一行「搜索「词」」= 显式提交，其余行是可点的联想词（本机历史 + 预拼装型号）；
 * - 命中片段加色加粗，超长词单行截断；
 * - 面板 **浮在内容上方**（absolute）而不是插进文档流：输入时不会把 tab 与结果往下顶；
 * - onMouseDown 阻止默认：按下时输入框不失焦（失焦会先卸载面板，click 就永远不触发）；
 * - 每行是原生 button，面板带 group 标签，键盘 Tab / Enter 可用。
 */
import { IconChevronRight, IconSearch } from "@/components/ui/Icons";
import { splitSearchHighlight } from "@/features/search/searchUtils";

export default function SearchSuggest({
  keyword,
  items,
  onPick,
}: {
  /** 当前输入词（面板只在非空时挂载） */
  keyword: string;
  /** 联想词（已去重、已排除与输入完全相同的项） */
  items: string[];
  onPick: (word: string) => void;
}) {
  const word = keyword.trim();
  if (!word) return null;
  return (
    <div
      className="lm-search-page__suggest"
      role="group"
      aria-label="搜索建议"
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        type="button"
        className="lm-search-page__suggest-row lm-search-page__suggest-row--submit"
        onClick={() => onPick(word)}
      >
        <IconSearch size={16} className="lm-search-page__suggest-icon" />
        <span className="lm-search-page__suggest-text lm-ellipsis-1">
          搜索「<b>{word}</b>」
        </span>
      </button>
      {items.map((item) => (
        <button key={item} type="button" className="lm-search-page__suggest-row" onClick={() => onPick(item)}>
          <IconSearch size={16} className="lm-search-page__suggest-icon" />
          <span className="lm-search-page__suggest-text lm-ellipsis-1">
            {splitSearchHighlight(item, word).map((part, index) =>
              part.hit ? <b key={index}>{part.text}</b> : <span key={index}>{part.text}</span>
            )}
          </span>
          <IconChevronRight size={14} strokeWidth={2} className="lm-search-page__suggest-arrow" />
        </button>
      ))}
    </div>
  );
}
