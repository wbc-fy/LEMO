"use client";

/**
 * 搜索起始态（没有查询词时）：本机历史胶囊 / 无历史时的诚实空态。
 *
 * 视觉照小红书、抖音的搜索页：灰底圆角胶囊，词与删除 × 在同一个胶囊内；
 * 全部清空是标题行右侧的垃圾桶图标（44 热区），不占一行文字链接。
 * 空态不说"热门"：项目没有真实热搜数据，只给本机历史说明与两个真实入口。
 */
import Link from "next/link";
import { IconClose, IconSearch, IconTrash } from "@/components/ui/Icons";

export default function SearchStart({
  history,
  onPick,
  onRemove,
  onClear,
}: {
  /** 本机历史（新词在前，最多 10 条） */
  history: string[];
  onPick: (word: string) => void;
  onRemove: (word: string) => void;
  onClear: () => void;
}) {
  if (!history.length) {
    return (
      <div className="lm-search-page__start">
        <span className="lm-search-page__empty-icon" aria-hidden>
          <IconSearch size={24} />
        </span>
        <p className="lm-search-page__empty-title">暂无搜索历史</p>
        <p className="lm-search-page__empty-hint">搜索过的关键词会保存在这台设备上，方便下次直达。</p>
        <div className="lm-search-page__empty-links">
          <Link href="/mod-parts">去逛改件</Link>
          <Link href="/kits">去逛模型库</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="lm-search-page__history">
      <div className="lm-search-page__history-head">
        <h2 className="lm-search-page__section-title">搜索历史</h2>
        <button
          type="button"
          className="lm-icon-btn lm-search-page__history-clear"
          aria-label="清空搜索历史"
          title="清空搜索历史"
          onClick={onClear}
        >
          <IconTrash size={18} />
        </button>
      </div>
      <ul className="lm-search-page__history-list">
        {history.map((word) => (
          <li key={word} className="lm-search-page__history-chip">
            <button type="button" className="lm-search-page__history-word" onClick={() => onPick(word)}>
              <span>{word}</span>
            </button>
            <button
              type="button"
              className="lm-search-page__history-x"
              aria-label={`删除搜索记录：${word}`}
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
