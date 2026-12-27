"use client";

import { useEffect, useState } from "react";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { cabinetCheckKey, localEditorDeadline } from "./cabinetPermit";

// Webpack 可能为同一组件的不同 import() 调用分配不同脚本。预缓存和实际打开必须复用同一个入口。
export const loadOfflineEditor = () => import("../cabinet/OfflineEditor");
export const loadYouth = () => import("./Youth");
type Editor = Awaited<ReturnType<typeof loadOfflineEditor>>["default"];

// 离线入口与常规路由互斥。不能把本机检查结果传给 AgeContext 或构造已通过的 YouthView。
export function useCabinetPermit(owner: string) {
  const [ready, setReady] = useState<{ owner: string; token: string; Editor: Editor }>();
  useEffect(() => {
    setReady(undefined);
    if (!owner || navigator.onLine) return;
    const token = pb().authStore.token;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout>;
    function close() {
      revision++;
      clearTimeout(timer);
      setReady(undefined);
    }
    async function check() {
      const request = ++revision;
      const until = await localEditorDeadline(owner, token);
      if (request !== revision) return;
      if (!until) return close();
      // 打开时只读已经预缓存的模块。缓存被系统清理时保留联网重试入口。
      const module = await loadOfflineEditor().catch(() => null);
      if (request !== revision) return;
      if (!module || navigator.onLine || until <= Date.now() || owner !== sessionUserId() ||
          token !== pb().authStore.token) return close();
      clearTimeout(timer);
      timer = setTimeout(close, until - Date.now());
      setReady({ owner, token, Editor: module.default });
    }
    function changed(event: StorageEvent) {
      if (event.key === cabinetCheckKey || event.key === "lemo.pb.auth" || event.key === null) close();
    }
    void check();
    const off = pb().authStore.onChange(close);
    window.addEventListener("online", close);
    window.addEventListener("storage", changed);
    document.addEventListener("visibilitychange", check);
    const tick = setInterval(check, 60000);
    return () => {
      revision++;
      off();
      clearInterval(tick);
      clearTimeout(timer);
      window.removeEventListener("online", close);
      window.removeEventListener("storage", changed);
      document.removeEventListener("visibilitychange", check);
    };
  }, [owner]);
  return ready && ready.owner === owner && !navigator.onLine && sessionUserId() === owner &&
    pb().authStore.token === ready.token ? ready.Editor : null;
}
