import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { clearIdentity, connectAccount, loadSession, SessionEnded, type ActiveSession as Session } from "@/lib/edition/session";

type View =
  | { phase: "ready"; session: Session }
  | { phase: "checking" | "expired" | "offline" | "failed"; session?: undefined };

// 遮住已渲染的私信、草稿和挂在 body 上的抽屉。确认还是同一人时原位恢复。
function cover(hidden: boolean) {
  document.documentElement.toggleAttribute("data-community-check", hidden);
}

export function useCommunitySession() {
  const [view, setView] = useState<View>({ phase: "checking" });
  const current = useRef<Session | undefined>(undefined);
  const generation = useRef(0);
  const pending = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);

  const clear = useCallback((phase: "expired" | "offline" | "checking" | "failed") => {
    generation.current++;
    pending.current = false;
    current.current = undefined;
    clearIdentity();
    flushSync(() => setView({ phase }));
    cover(false);
  }, []);

  const verify = useCallback(async (background = false) => {
    const version = ++generation.current;
    pending.current = true;
    if (!current.current) setView({ phase: "checking" });
    else if (!background) cover(true);
    const failed = new URLSearchParams(window.location.search).get("entry") === "failed";
    try {
      const next = await loadSession();
      if (generation.current !== version) return;
      if (failed) return clear("failed");
      const previous = current.current;
      if (previous?.subject !== next.subject || previous.admin !== next.admin || previous.revision !== next.revision) {
        // 先卸载旧身份的草稿和弹窗，换票期间不允许沿用旧页面。
        if (previous) {
          current.current = undefined;
          flushSync(() => setView({ phase: "checking" }));
        }
        await connectAccount(next, () => generation.current === version);
        if (generation.current !== version) return;
        current.current = next;
        flushSync(() => setView({ phase: "ready", session: next }));
      }
      pending.current = false;
      cover(document.hidden);
    } catch (error) {
      if (generation.current === version) clear(failed ? "failed" : error instanceof SessionEnded ? "expired" : "offline");
    }
  }, [clear]);

  useEffect(() => {
    let away = false;
    const hide = () => {
      away = true;
      // 进入浏览器往返缓存前，移除正文、私信、草稿和所有确认步骤。
      clear("checking");
    };
    const show = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      away = false;
      void verify();
    };
    const resume = () => {
      if (away) return;
      if (document.hidden) {
        if (current.current) cover(true);
      } else if (!pending.current) void verify();
    };
    const changed = () => { if (!away) void verify(); };
    // 同源页只通知“重新核验”，不广播身份、登录凭据或正文。收到通知不再转发。
    if (typeof BroadcastChannel === "function") {
      channel.current = new BroadcastChannel("lemo.community.session");
      channel.current.onmessage = changed;
      channel.current.postMessage("verify");
    }
    const expire = () => {
      clear("expired");
      channel.current?.postMessage("verify");
    };
    window.addEventListener("lemo:community-expired", expire);
    const timer = window.setInterval(() => {
      if (!away && !document.hidden && !pending.current && current.current) void verify(true);
    }, 60000);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    void verify();
    return () => {
      generation.current++;
      current.current = undefined;
      channel.current?.close();
      channel.current = null;
      window.clearInterval(timer);
      window.removeEventListener("lemo:community-expired", expire);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
      cover(false);
    };
  }, [verify, clear]);

  return { view, verify };
}
