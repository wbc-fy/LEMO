"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { publicationFavorite, publicationLike } from "@/lib/edition/publication-interactions";
import { publicationTransport } from "@/lib/edition/session";
import { reactionFeedback } from "@/lib/experience";

// 由 PublicationThread 按公开号及会话版本重建。输入框展开期间也保留同一份在途操作。
export function usePublicationLike(id: string) {
  return useToggle(id, "likes", publicationLike);
}

export function usePublicationFavorite(id: string) {
  return useToggle(id, "favorites", publicationFavorite);
}

function useToggle<T extends { liked: boolean } | { favorited: boolean }>(
  id: string, permission: "likes" | "favorites",
  request: (...args: Parameters<typeof publicationLike>) => Promise<T>,
) {
  const [state, setState] = useState<T>();
  const [loading, setLoading] = useState(true);
  const pending = useRef(false);
  const toast = useToast();
  const [transport] = useState(() => id ? publicationTransport() : null);

  useEffect(() => {
    if (!transport?.[permission]) return;
    let current = true;
    void request(transport, id, false).then(value => {
      if (current && transport.current()) setState(value);
    }).catch(() => {
      if (current) setState(undefined);
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [id, transport, permission, request]);

  if (!transport?.[permission] || !transport.current()) return null;
  async function activate(button: HTMLButtonElement) {
    if (!transport?.current() || pending.current || loading) return;
    pending.current = true;
    setLoading(true);
    try {
      // 网络失败时不能确定上一次切换是否生效。再次点击只核对状态，不重发切换。
      const next = await request(transport, id, !!state);
      if (!transport.current()) return;
      setState(next);
      if (state && button.isConnected) {
        const active = "liked" in next ? next.liked : next.favorited;
        reactionFeedback(button, active);
        toast.show((active ? "已" : "已取消") + (permission === "likes" ? "喜欢" : "收藏"), active ? "success" : "info");
      }
    } catch {
      if (transport.current()) {
        setState(undefined);
        if (button.isConnected) toast.show(permission === "likes" ? "暂时无法确认点赞状态，请点击爱心重新查询" :
          "暂时无法确认收藏状态，请点击星标重新查询", "info");
      }
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }
  return { state, loading, activate };
}
