"use client";

/**
 * 作品点赞（概念图 05 底栏 ♡）。登录后可点，离线/未登录给登录入口；
 * 计数来自服务端（集合 totalItems），乐观更新失败回滚。
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IconHeart } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { getModPartLikeCount, isModPartLiked, setModPartLiked } from "@/lib/api/modparts";

export default function LikePartButton({ partId }: { partId: string }) {
  const router = useRouter();
  const toast = useToast();
  const { user, isLoggedIn, isRemote, ready } = useAuth();
  const [liked, setLiked] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const ownerId = user?.id;

  useEffect(() => {
    let active = true;
    if (!ownerId || !isLoggedIn || !isRemote) {
      setLiked(false);
      setCount(null);
      return;
    }
    void Promise.all([isModPartLiked(partId), getModPartLikeCount(partId)])
      .then(([isLiked, total]) => {
        if (!active) return;
        setLiked(isLiked);
        setCount(total);
      })
      .catch(() => { if (active) setCount(null); });
    return () => { active = false; };
  }, [ownerId, isLoggedIn, isRemote, partId]);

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
    setCount((prev) => (prev === null ? prev : Math.max(0, prev + (next ? 1 : -1))));
    try {
      await setModPartLiked(partId, next);
    } catch {
      setLiked(!next);
      setCount((prev) => (prev === null ? prev : Math.max(0, prev + (next ? -1 : 1))));
      toast.show("点赞未生效，请重试", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className="lm-v31-work-actions__icon"
      aria-pressed={liked}
      aria-label={liked ? "取消点赞" : "点赞"}
      disabled={!ready || busy}
      onClick={() => void toggle()}
    >
      <IconHeart size={22} strokeWidth={liked ? 2.4 : 1.8} aria-hidden />
      {count !== null && count > 0 ? <span>{count}</span> : null}
    </button>
  );
}
