"use client";

/**
 * 改件收藏按钮（改件详情页固定互动栏，2026-12-03）。
 *
 * 状态机：未登录 → 点它去登录（带回跳）；离线 → 提示不可用；远程登录 → 查一次
 * 服务端真实状态，点击乐观更新、失败回滚；查询失败时按钮变成「重试收藏状态」。
 * 详情页数字由服务端计数与本次操作推算。
 */
import { IconStar } from "@/components/ui/Icons";
import { formatWan } from "@/lib/utils";
import { usePartReaction } from "@/features/modparts/usePartReaction";

export default function FavoritePartButton({ partId, onRemove, iconOnly = false, initialCount = 0 }: { partId: string; onRemove?: () => void; iconOnly?: boolean; initialCount?: number }) {
  const { active, count, failed, disabled, toggle } = usePartReaction("favorite", partId, initialCount, (value) => {
    if (!value) onRemove?.();
  });

  /* 概念图 05 底栏只放图标：iconOnly 时不带文字标签，语义全交给 aria-label */
  return (
    <button
      type="button"
      className={iconOnly ? "lm-v31-work-actions__icon lm-favorite-toggle" : "lm-btn lm-btn--secondary lm-favorite-toggle"}
      aria-pressed={failed ? undefined : active}
      aria-label={failed ? "重试收藏状态" : active ? "取消收藏" : "收藏"}
      disabled={disabled}
      title={failed ? "重试收藏状态" : undefined}
      onClick={() => void toggle()}
    >
      <IconStar
        size={iconOnly ? 22 : 20}
        filled={active}
        aria-hidden
      />
      {!iconOnly ? <span className="lm-favorite-toggle__label">{failed ? "重试收藏状态" : active ? "已收藏" : "收藏"}</span> : null}
      {iconOnly ? <span className="lm-v31-work-actions__count lm-reaction-count">{failed ? "重试" : formatWan(count)}</span> : null}
    </button>
  );
}
