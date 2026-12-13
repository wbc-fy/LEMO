"use client";

/**
 * 改件发现页「最近搜索」面板（Batch 02C）。
 *
 * 纯展示：历史数据、持久化与"什么时候展开"都由 ModPartDiscoveryFilters 持有。
 * - 无历史时**不渲染**（调用方只在有历史时挂载，这里再返回 null 兜底），避免空白面板。
 * - 单条删除 + 全部清除都是 44px 实体热区；删除按钮带明确 aria-label。
 * - 点击关键词复用页面的搜索机制（onPick 只回传词，不自己发请求）。
 */
import { IconClose, IconSearch } from "@/components/ui/Icons";

export default function ModPartSearchHistory({
  items,
  onPick,
  onRemove,
  onClear,
}: {
  items: string[];
  onPick: (keyword: string) => void;
  onRemove: (keyword: string) => void;
  onClear: () => void;
}) {
  if (!items.length) return null;
  return (
    <div
      className="lm-discovery__history"
      role="group"
      aria-label="最近搜索"
      /* 阻止按下历史项时把焦点从输入框移走：手机上键盘不会收起，桌面端也不会丢焦点 */
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="lm-discovery__history-head">
        <span className="lm-discovery__history-title">最近搜索</span>
        <button type="button" className="lm-discovery__history-clear" onClick={onClear}>
          清除历史
        </button>
      </div>
      <ul className="lm-discovery__history-list">
        {items.map((word) => (
          <li key={word} className="lm-discovery__history-item">
            <button type="button" className="lm-discovery__history-term" onClick={() => onPick(word)}>
              <IconSearch size={14} />
              <span>{word}</span>
            </button>
            <button
              type="button"
              className="lm-discovery__history-remove"
              aria-label={`删除搜索历史：${word}`}
              onClick={() => onRemove(word)}
            >
              <IconClose size={13} strokeWidth={2} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
