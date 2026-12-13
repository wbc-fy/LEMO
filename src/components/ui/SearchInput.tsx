"use client";

/**
 * 搜索框（规范 §04.1：高度 44–48px、浅灰底、搜索图标；
 * 历史/热门关键词进入搜索页再展开，避免首页拥挤 —— 首版为就地过滤）
 */
import { useRef } from "react";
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
  /** 回车/搜索键的显式提交（可选；输入法组合中的回车不算提交） */
  onSubmit?: (value: string) => void;
}

export default function SearchInput({
  value,
  onChange,
  placeholder = "搜索模型、帖子、玩家…",
  ariaLabel = "搜索",
  className,
  autoFocus = false,
  onSubmit,
}: SearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <label className={cn("lm-search", className)}>
      <span className="lm-search__icon" aria-hidden style={{ display: "inline-flex", color: "var(--lemo-text-muted)" }}>
        <IconSearch size={18} />
      </span>
      <span className="lm-sr-only">{ariaLabel}</span>
      <input
        ref={inputRef}
        className="lm-search__input"
        type="search"
        value={value ?? ""}
        placeholder={placeholder}
        autoFocus={autoFocus}
        enterKeyHint="search"
        onChange={(e) => onChange(e.target.value)}
        // 回车收起移动端软键盘，避免遮挡内容；显式提交（如记搜索历史）只在非输入法组合时触发
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          if ((e.nativeEvent as KeyboardEvent).isComposing) return;
          onSubmit?.(value ?? "");
          (e.target as HTMLInputElement).blur();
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
            /* 清空按钮会随 value 变空而卸载：把焦点交回输入框，
               否则焦点掉到 body（键盘用户要多 Tab 回来，历史面板也收不起来） */
            inputRef.current?.focus();
          }}
        >
          <IconClose size={15} strokeWidth={2} />
        </button>
      ) : null}
    </label>
  );
}
