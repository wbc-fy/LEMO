import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { communityCall, loadSession, SessionEnded, type Session } from "./session";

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
  const session = view.session;

  const clear = useCallback((phase: "expired" | "offline" | "checking" | "failed") => {
    generation.current++;
    pending.current = false;
    current.current = undefined;
    flushSync(() => setView({ phase }));
    cover(false);
  }, []);

  const verify = useCallback(async () => {
    const version = ++generation.current;
    pending.current = true;
    if (current.current) cover(true);
    else setView({ phase: "checking" });
    const failed = new URLSearchParams(window.location.search).get("entry") === "failed";
    try {
      const next = await loadSession();
      if (generation.current !== version) return;
      if (failed) return clear("failed");
      const previous = current.current;
      if (previous?.subject !== next.subject || previous.admin !== next.admin) {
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
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
      cover(false);
    };
  }, [verify, clear]);

  const request = useCallback(async <T,>(path: string, body?: unknown) => {
    // 用会话实例拦截 A → B → A 期间迟到的结果，避免旧请求使新会话下线。
    if (!session || current.current !== session) throw new SessionEnded("请重新进入国际社区");
    const version = generation.current;
    try {
      const result = await communityCall<T>(session.subject, path, body);
      if (current.current !== session) throw new SessionEnded("账号已切换");
      return result;
    } catch (error) {
      if (error instanceof SessionEnded && current.current === session && generation.current === version) {
        clear("expired");
        channel.current?.postMessage("verify");
      }
      throw error;
    }
  }, [session, clear]);

  return { view, request, verify };
}
