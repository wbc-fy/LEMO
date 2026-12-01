"use client";

/**
 * 搜索框（规范 §04.1：高度 44–48px、浅灰底、搜索图标；
 * 历史/热门关键词进入搜索页再展开，避免首页拥挤 —— 首版为就地过滤）
 */
import { IconClose, IconSearch } from "@/components/ui/Icons";
import { cn } from "@/lib/utils";

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** 无障碍标签（读屏器） */
  ariaLabel?: string;
  className?: string;
  /** 挂载即聚焦（就地展开式搜索：省掉"点开后再点输入框"的第二次点击） */
  autoFocus?: boolean;
  onClear?: () => void;
  maxLength?: number;
}

export default function SearchInput({
  value,
  onChange,
  placeholder = "搜索模型、帖子、玩家…",
  ariaLabel = "搜索",
  className,
  autoFocus = false,
  onClear,
  maxLength,
}: SearchInputProps) {
  return (
    <div className={cn("lm-search", className)}>
      <span className="lm-search__icon" aria-hidden>
        <IconSearch size={18} />
      </span>
      <input
        className="lm-search__input"
        type="search"
        value={value ?? ""}
        placeholder={placeholder}
        aria-label={ariaLabel}
        maxLength={maxLength}
        autoFocus={autoFocus}
        enterKeyHint="search"
        onChange={(e) => onChange(e.target.value)}
        // 回车收起移动端软键盘，避免遮挡内容
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
      {/* 有输入时提供一键清空（触控热区足够大） */}
      {value ? (
        <button
          type="button"
          className="lm-icon-btn"
          style={{ flex: "none" }}
          aria-label="清空搜索"
          onClick={() => {
            onChange("");
            onClear?.();
          }}
        >
          <IconClose size={15} strokeWidth={2} />
        </button>
      ) : null}
    </div>
  );
}
