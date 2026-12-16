"use client";

import { useEffect, useState } from "react";
import { apiConfig } from "@/lib/config";
import { useToast } from "./Toast";

type Status = "ok" | "offline" | "checking" | "unreachable";

export default function NetworkStatus() {
  const [status, setStatus] = useState<Status>("ok");
  const { show } = useToast();
  useEffect(() => {
    let timer: number | undefined;
    let pending: AbortController | undefined;
    let delay = 4000;
    let current: Status = "ok";
    function update(next: Status) {
      current = next;
      setStatus(next);
    }
    function stop() {
      window.clearTimeout(timer);
      pending?.abort();
      pending = undefined;
    }
    function offline() {
      stop();
      update("offline");
    }
    function schedule() {
      if (document.hidden) return;
      timer = window.setTimeout(check, delay);
      delay = Math.min(60000, delay * 2);
    }
    function failed() {
      if (!navigator.onLine) return offline();
      if (current !== "ok") return;
      update("unreachable");
      schedule();
    }
    async function check() {
      if (!navigator.onLine) return offline();
      if (pending) return;
      window.clearTimeout(timer);
      const request = new AbortController();
      pending = request;
      update("checking");
      const timeout = window.setTimeout(() => request.abort(), 5000);
      try {
        const mock = apiConfig.backend === "mock";
        const response = await fetch(mock ? "/app-version.json" : apiConfig.pbUrl + "/api/health",
          { cache: "no-store", signal: request.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (mock ? !data.latestVersionCode : data.code !== 200) throw new Error();
        if (pending !== request) return;
        delay = 4000;
        update("ok");
        show("连接已恢复，可以重新操作", "success");
      } catch {
        if (pending !== request) return;
        update(navigator.onLine ? "unreachable" : "offline");
        if (navigator.onLine) schedule();
      } finally {
        window.clearTimeout(timeout);
        if (pending === request) pending = undefined;
      }
    }
    function resume() {
      if (!document.hidden && current !== "ok") void check();
    }
    const events = new AbortController();
    const options = { signal: events.signal };
    window.addEventListener("offline", offline, options);
    window.addEventListener("online", check, options);
    window.addEventListener("lemo:unreachable", failed, options);
    window.addEventListener("lemo:reconnect", check, options);
    document.addEventListener("visibilitychange", resume, options);
    if (!navigator.onLine) offline();
    return () => { events.abort(); stop(); };
  }, [show]);

  if (status === "ok") return null;
  return <aside className="lm-connectivity" role="status">
    <span>{status === "offline" ? "网络已断开" : status === "checking" ? "正在检查连接…" : "暂时无法连接乐模"}</span>
    <button type="button" disabled={status === "checking"}
      onClick={() => window.dispatchEvent(new Event("lemo:reconnect"))}>重新连接</button>
  </aside>;
}
