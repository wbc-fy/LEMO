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
import { useRouter } from "next/navigation";
import { IconHeart } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { isModPartLiked, setModPartLiked } from "@/lib/api/modparts";
import { cn, formatWan } from "@/lib/utils";

const SPARKS = [0, 45, 90, 135, 180, 225, 270, 315];

export default function LikePartButton({ partId, initialCount = 0 }: { partId: string; initialCount?: number }) {
  const router = useRouter();
  const toast = useToast();
  const { user, isLoggedIn, isRemote, ready } = useAuth();
  const [liked, setLiked] = useState(false);
  const [count, setCount] = useState(initialCount);
  const [busy, setBusy] = useState(false);
  const [burst, setBurst] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownerId = user?.id;

  useEffect(() => {
    setCount(initialCount);
  }, [initialCount]);

  useEffect(() => {
    let active = true;
    if (!ownerId || !isLoggedIn || !isRemote) {
      setLiked(false);
      return;
    }
    void isModPartLiked(partId)
      .then((value) => { if (active) setLiked(value); })
      .catch(() => { /* 查不到就按未赞展示，点击时再以服务端为准 */ });
    return () => { active = false; };
  }, [ownerId, isLoggedIn, isRemote, partId]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function toggle() {
    if (!isLoggedIn) {
      router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    if (!isRemote) { toast.show("当前离线，暂时无法点赞", "info"); return; }
    if (busy) return;
    setBusy(true);
    const next = !liked;
    setLiked(next);
    setCount((prev) => Math.max(0, prev + (next ? 1 : -1)));
    if (next) {
      // 每次点赞都重新触发一次溅射（key 变化让动画重放）
      setBurst((n) => n + 1);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setBurst(0), 700);
    }
    try {
      await setModPartLiked(partId, next);
    } catch {
      setLiked(!next);
      setCount((prev) => Math.max(0, prev + (next ? -1 : 1)));
      toast.show("点赞未生效，请重试", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className="lm-v31-work-actions__icon lm-like"
      aria-pressed={liked}
      aria-label={liked ? `取消点赞，共 ${count} 个赞` : `点赞，共 ${count} 个赞`}
      disabled={!ready || busy}
      onClick={() => void toggle()}
    >
      <span className={cn("lm-like__icon", liked && burst > 0 && "lm-like__icon--pop")} key={burst}>
        <IconHeart size={22} strokeWidth={liked ? 2.4 : 1.8} filled={liked} aria-hidden />
        {burst ? SPARKS.map((angle) => (
          <i key={angle} className="lm-like__spark" style={{ "--a": `${angle}deg` } as React.CSSProperties} aria-hidden />
        )) : null}
      </span>
      <span className="lm-v31-work-actions__count">{formatWan(count)}</span>
    </button>
  );
}
