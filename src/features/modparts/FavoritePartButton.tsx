"use client";

/**
 * 改件收藏按钮（改件详情页固定互动栏，2026-12-03）。
 *
 * 状态机：未登录 → 点它去登录（带回跳）；离线 → 提示不可用；远程登录 → 查一次
 * 服务端真实状态，点击乐观更新、失败回滚；查询失败时按钮变成「重试收藏状态」。
 * 只反映「我收藏了没有」，不做全站计数（收藏列表页另议）。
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
      className={iconOnly ? "lm-v31-work-actions__icon lm-v31-part-favorite" : "lm-btn lm-btn--secondary lm-v31-part-favorite"}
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
      {iconOnly ? null : (failed ? "重试收藏状态" : active ? "已收藏" : "收藏")}
      {iconOnly ? <span className="lm-v31-work-actions__count">{failed ? "重试" : formatWan(count)}</span> : null}
    </button>
  );
}
