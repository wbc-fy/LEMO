"use client";

import { IconHeart } from "@/components/ui/Icons";
import { usePartReaction } from "@/features/modparts/usePartReaction";
import { formatWan } from "@/lib/utils";

export default function LikePartButton({ partId, initialCount = 0 }: { partId: string; initialCount?: number }) {
  const { active: liked, count, disabled, failed, toggle } = usePartReaction("like", partId, initialCount);

  return (
    <button
      type="button"
      className="lm-v31-work-actions__icon"
      aria-pressed={failed ? undefined : liked}
      aria-label={failed ? "重试点赞状态" : liked ? `取消点赞，共 ${count} 个赞` : `点赞，共 ${count} 个赞`}
      disabled={disabled}
      title={failed ? "重试点赞状态" : undefined}
      onClick={() => void toggle()}
    >
      <IconHeart size={22} strokeWidth={1.8} filled={liked} aria-hidden />
      <span className="lm-v31-work-actions__count lm-reaction-count">{failed ? "重试" : formatWan(count)}</span>
    </button>
  );
}
