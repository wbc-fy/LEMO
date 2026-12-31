"use client";

import { useLayoutEffect, type RefObject } from "react";

// 数据加载完成后恢复一次，离开前取消未执行的滚动。
export function useRestorePosition(restoreTop:RefObject<number | null>, waiting:boolean) {
  useLayoutEffect(() => {
    if (waiting || restoreTop.current === null) return;
    const frame = requestAnimationFrame(() => {
      if (restoreTop.current === null) return;
      window.scrollTo({ top: restoreTop.current, behavior: "instant" });
      restoreTop.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [restoreTop, waiting]);
}
