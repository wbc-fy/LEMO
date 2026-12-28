"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { featureFlags } from "@/lib/config";

const Pet = lazy(() => import("./MascotPet"));

export default function MascotLoader() {
  const [mounted, setMounted] = useState(false);
  /* 挂载时机（2026-12-07 首屏性能批）：桌宠是装饰层，不进首屏关键路径。等首帧绘制
     完成后在主线程空闲时再挂——此前挂载即渲染 + 读 localStorage + 挂 4 个监听器 +
     请求表情图，全部挤在水合窗口里。慢机/长任务时最多等 2s，不会永久不出现。 */
  useEffect(() => {
    let idleId: number | undefined;
    let timer: number | undefined;
    const activate = () => {
      setMounted(true);
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    if (typeof ric === "function") {
      idleId = ric(activate, { timeout: 2_000 });
      return () => {
        if (idleId !== undefined) cic?.(idleId);
      };
    }
    timer = window.setTimeout(activate, 1_200);
    return () => window.clearTimeout(timer);
  }, []);

  // 受限操作不用等到浏览器空闲。气泡内容由小乐挂载后读取。
  useEffect(() => {
    if (mounted) return;
    const show = () => setMounted(true);
    window.addEventListener("lemo:mascot-hint", show);
    return () => window.removeEventListener("lemo:mascot-hint", show);
  }, [mounted]);

  return featureFlags.mascot && mounted ? <Suspense fallback={null}><Pet /></Suspense> : null;
}
