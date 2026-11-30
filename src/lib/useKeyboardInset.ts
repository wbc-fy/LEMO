"use client";

import { useEffect } from "react";

/**
 * 软键盘高度 → `--lemo-keyboard-inset`
 *
 * 移动端 `position: fixed; bottom: 0` 的输入栏/抽屉在键盘弹起后会被遮住：
 * Chrome 可用 `interactiveWidget: "resizes-content"` 让布局视口缩小，但 iOS
 * Safari 忽略该 meta，仍需读 `visualViewport`。本 hook 只写一个 CSS 变量，
 * 吸底组件在样式里消费，避免每个页面各写一套 resize 逻辑。
 *
 * 值 = 布局视口底部到可视视口底部的距离；键盘收起或桌面端恒为 0。
 */
export function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const root = document.documentElement;
    let frame = 0;
    let focusTimer = 0;

    const sync = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        const inset = Math.max(
          0,
          Math.round(window.innerHeight - vv.height - vv.offsetTop)
        );
        root.style.setProperty("--lemo-keyboard-inset", `${inset}px`);
      });
    };

    const syncAfterFocus = () => {
      if (focusTimer) window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(sync, 120);
    };

    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    window.addEventListener("orientationchange", sync);
    window.addEventListener("focusin", sync);
    window.addEventListener("focusout", syncAfterFocus);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      if (focusTimer) window.clearTimeout(focusTimer);
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      window.removeEventListener("orientationchange", sync);
      window.removeEventListener("focusin", sync);
      window.removeEventListener("focusout", syncAfterFocus);
      root.style.removeProperty("--lemo-keyboard-inset");
    };
  }, []);
}
