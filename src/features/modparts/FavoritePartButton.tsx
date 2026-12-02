"use client";

/**
 * 改件收藏按钮（改件详情页固定互动栏，2026-12-03）。
 *
 * 状态机：未登录 → 点它去登录（带回跳）；离线 → 提示不可用；远程登录 → 查一次
 * 服务端真实状态，点击乐观更新、失败回滚；查询失败时按钮变成「重试收藏状态」。
 * 只反映「我收藏了没有」，不做全站计数（收藏列表页另议）。
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IconStar } from "@/components/ui/Icons";
import { formatWan } from "@/lib/utils";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { isModPartFavorite, setModPartFavorite } from "@/lib/api/modparts";

export default function FavoritePartButton({ partId, onRemove, iconOnly = false, initialCount = 0 }: { partId: string; onRemove?: () => void; iconOnly?: boolean; initialCount?: number }) {
  const router = useRouter();
  const toast = useToast();
  const { ready, user, isLoggedIn, isRemote } = useAuth();
  const [initial, setInitial] = useState<boolean | null>(null);
  /** 收藏数：服务端 mod_parts.favoriteCount（钩子原子增减），点击乐观 ±1 */
  const [count, setCount] = useState(initialCount);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const ownerId = user?.id;

  useEffect(() => {
    let active = true;
    setInitial(null);
    setFailed(false);
    if (ownerId && isLoggedIn && isRemote) {
      void isModPartFavorite(partId)
        .then((value) => { if (active) setInitial(value); })
        .catch(() => { if (active) setFailed(true); });
    }
    return () => { active = false; };
  }, [ownerId, isLoggedIn, isRemote, partId, retry]);

  async function change() {
    if (!isLoggedIn) {
      router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    if (failed) { setRetry((counter) => counter + 1); return; }
    if (!isRemote) { toast.show("当前离线，暂时无法收藏", "info"); return; }
    if (initial === null || busy) return;
    setBusy(true);
    const next = !initial;
    setInitial(next);
    setCount((prev) => Math.max(0, prev + (next ? 1 : -1)));
    try {
      await setModPartFavorite(partId, next);
      if (!next) onRemove?.();
    } catch {
      setInitial(!next);
      setCount((prev) => Math.max(0, prev + (next ? -1 : 1)));
      toast.show("收藏状态未更新，请重试", "error");
    } finally {
      setBusy(false);
    }
  }

  /* 概念图 05 底栏只放图标：iconOnly 时不带文字标签，语义全交给 aria-label */
  return (
    <button
      type="button"
      className={iconOnly ? "lm-v31-work-actions__icon lm-v31-part-favorite" : "lm-btn lm-btn--secondary lm-v31-part-favorite"}
      aria-pressed={initial === true}
      aria-label={failed ? "重试收藏状态" : initial ? "取消收藏" : "收藏"}
      disabled={!ready || busy || (isLoggedIn && isRemote && initial === null && !failed)}
      onClick={() => void change()}
    >
      <IconStar
        size={iconOnly ? 22 : 20}
        filled={initial === true}
        aria-hidden
      />
      {iconOnly ? null : (failed ? "重试收藏状态" : initial ? "已收藏" : "收藏")}
      {iconOnly ? <span className="lm-v31-work-actions__count">{formatWan(count)}</span> : null}
    </button>
  );
}
