"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { publicationLike } from "@/lib/edition/publication-interactions";
import { publicationTransport } from "@/lib/edition/session";
import { reactionFeedback } from "@/lib/experience";

// 由 PublicationThread 按公开号及会话版本重建。输入框展开期间也保留同一份在途操作。
export function usePublicationLike(id: string) {
  const [state, setState] = useState<Awaited<ReturnType<typeof publicationLike>>>();
  const [loading, setLoading] = useState(true);
  const pending = useRef(false);
  const toast = useToast();
  const [transport] = useState(() => id ? publicationTransport() : null);

  useEffect(() => {
    if (!transport?.likes) return;
    let current = true;
    void publicationLike(transport, id, false).then(value => {
      if (current && transport.current()) setState(value);
    }).catch(() => {
      if (current) setState(undefined);
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [id, transport]);

  if (!transport?.likes || !transport.current()) return null;
  async function activate(button: HTMLButtonElement) {
    if (!transport?.current() || pending.current || loading) return;
    pending.current = true;
    setLoading(true);
    try {
      // 网络失败时不能确定上一次切换是否生效。再次点击只核对状态，不重发切换。
      const next = await publicationLike(transport, id, !!state);
      if (!transport.current()) return;
      setState(next);
      if (state && button.isConnected) {
        reactionFeedback(button, next.liked);
        toast.show(next.liked ? "已喜欢" : "已取消喜欢", next.liked ? "success" : "info");
      }
    } catch {
      if (transport.current()) {
        setState(undefined);
        toast.show("暂时无法确认点赞状态，请点击爱心重新查询", "info");
      }
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }
  return { state, loading, activate };
}
