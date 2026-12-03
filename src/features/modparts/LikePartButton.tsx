"use client";

/**
 * 作品点赞（概念图 05 底栏 ♡）。
 *
 * - 计数显示在图标**右侧**（站长令），≥1 万走 `1.1W` 写法。
 * - 点赞成功时：爱心变红色实心 + 一次「弹跳」+ 8 粒溅射（纯 CSS 动画，
 *   位置/角度由 `--a` 变量给出），不是只换背景色；`prefers-reduced-motion`
 *   下动画自动关闭（样式层处理）。
 * - 计数以服务端 `mod_parts.likeCount` 为准（钩子原子增减），点击乐观 ±1、失败回滚。
 */
import { useEffect, useRef, useState } from "react";
import { IconHeart } from "@/components/ui/Icons";
import { usePartReaction } from "@/features/modparts/usePartReaction";
import { cn, formatWan } from "@/lib/utils";

const SPARKS = [0, 45, 90, 135, 180, 225, 270, 315];

export default function LikePartButton({ partId, initialCount = 0 }: { partId: string; initialCount?: number }) {
  const [burst, setBurst] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { active: liked, count, disabled, failed, toggle } = usePartReaction("like", partId, initialCount, (active) => {
    if (!active) return;
    setBurst((value) => value + 1);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setBurst(0), 700);
  });

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <button
      type="button"
      className="lm-v31-work-actions__icon lm-like"
      aria-pressed={failed ? undefined : liked}
      aria-label={failed ? "重试点赞状态" : liked ? `取消点赞，共 ${count} 个赞` : `点赞，共 ${count} 个赞`}
      disabled={disabled}
      title={failed ? "重试点赞状态" : undefined}
      onClick={() => void toggle()}
    >
      <span className={cn("lm-like__icon", liked && burst > 0 && "lm-like__icon--pop")} key={burst}>
        <IconHeart size={22} strokeWidth={liked ? 2.4 : 1.8} filled={liked} aria-hidden />
        {burst ? SPARKS.map((angle) => (
          <i key={angle} className="lm-like__spark" style={{ "--a": `${angle}deg` } as React.CSSProperties} aria-hidden />
        )) : null}
      </span>
      <span className="lm-v31-work-actions__count">{failed ? "重试" : formatWan(count)}</span>
    </button>
  );
}
