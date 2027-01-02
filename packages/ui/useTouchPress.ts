"use client";

import { useEffect } from "react";

/** 触屏按压目标：与 components/buttons.css 的按压选择器保持同一覆盖范围。 */
const PRESSABLE = [
  "button",
  'input[type="button"], input[type="submit"], input[type="reset"]',
  ".lm-btn, .lm-icon-btn, .lm-chip, .lm-list-item, .lm-fab, .lm-topnav__publish",
  "a[href]",
  "summary",
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  "label",
  "[data-lm-pressable]",
].join(",");

/** 触屏手势取消时立即复位。卡片先区分轻点与滚动，其他按钮在按下时反馈。 */
export function useTouchPress() {
  useEffect(() => {
    type Press = { element: Element; id: number; x: number; y: number; started: number; timer?: number };
    let press: Press | undefined;
    const clear = () => {
      if (!press) return;
      window.clearTimeout(press.timer);
      press.element.removeAttribute("data-lm-pressed");
      press = undefined;
    };
    const down = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || !event.isPrimary || !(event.target instanceof Element)) return;
      clear();
      const element = event.target.closest(PRESSABLE);
      if (!element || element.matches(":disabled, [aria-disabled=true]")) return;
      // 只为会触发选择/上传的 label 提供按压反馈；文字标签跟着输入框走，不缩放。
      if (element.tagName === "LABEL" && !element.querySelector('input[type="checkbox"], input[type="radio"], input[type="file"]')) return;
      press = { element, id: event.pointerId, x: event.clientX, y: event.clientY, started: performance.now() };
      if (element.matches(".lm-note, .lm-card")) {
        press.timer = window.setTimeout(() => element.setAttribute("data-lm-pressed", ""), 90);
      } else {
        element.setAttribute("data-lm-pressed", "");
      }
    };
    const move = (event: PointerEvent) => {
      if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) clear();
    };
    const up = (event: PointerEvent) => {
      const current = press;
      if (current?.id !== event.pointerId) return;
      // 快速轻点至少跨过一次绘制。滚动、取消和下一次按压仍同步清除。
      const elapsed = current.element.hasAttribute("data-lm-pressed")
        ? performance.now() - current.started : 0;
      if (elapsed >= 100) return clear();
      window.clearTimeout(current.timer);
      current.element.setAttribute("data-lm-pressed", "");
      current.timer = window.setTimeout(clear, 100 - elapsed);
    };
    const controller = new AbortController();
    const options = { capture: true, passive: true, signal: controller.signal };
    window.addEventListener("pointerdown", down, options);
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", up, options);
    window.addEventListener("pointercancel", clear, options);
    window.addEventListener("blur", clear, options);
    window.addEventListener("pagehide", clear, options);
    document.addEventListener("visibilitychange", clear, options);
    return () => {
      controller.abort();
      clear();
    };
  }, []);
}
