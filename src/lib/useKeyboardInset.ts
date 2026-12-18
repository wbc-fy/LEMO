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
 * 两个防误判（2026-11-30 评审修复）：
 *   1. **双指缩放不是键盘**：visualViewport.height 在 pinch-zoom 时同样缩小，
 *      但 vv.scale > 1；此时必须把 inset 归零，否则整条底栏会被凭空顶起。
 *   2. **只有可编辑元素聚焦才是键盘**：聚焦 input/textarea/contenteditable 时
 *      才计算高度差；点空白失焦后（iOS 键盘收起会先失焦）再归零，避免
 *      「缩放后停在半空」或「键盘收起仍留着占位」。
 *
 * 值 = 布局视口底部到可视视口底部的距离；键盘收起/桌面端恒为 0。
 */
function hasEditableFocus(): boolean {
  const el = document.activeElement;
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
}

export function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const root = document.documentElement;
    let frame = 0;
    let focusTimer = 0;

    let previous = 0;
    const sync = () => {
      // 无键盘时地址栏伸缩、视口平移无需调度绘制。已打开时仍须处理失焦归零。
      if (frame || (previous === 0 && !hasEditableFocus())) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        /* 双指放大时 vv.height 变小但这不是键盘；缩放状态下不位移底栏 */
        const zoomed = typeof vv.scale === "number" && vv.scale > 1.01;
        const inset =
          zoomed || !hasEditableFocus()
            ? 0
            : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        if (previous === inset) return;
        previous = inset;
        root.style.setProperty("--lemo-keyboard-inset", `${inset}px`);
      });
    };

    /* focusout 后键盘收起的动画/布局有一两帧延迟，稍等再算 */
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
