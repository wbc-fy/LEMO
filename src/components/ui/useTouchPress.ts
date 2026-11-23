"use client";

import { useEffect } from "react";

/** 可滚动区域里的原生 :active 有时要等到抬手才生效。仅补触摸样式，点击仍交给浏览器。 */
export function useTouchPress() {
  useEffect(() => {
    let press: { element: Element; id: number; x: number; y: number } | undefined;
    const clear = () => {
      press?.element.removeAttribute("data-lm-pressed");
      press = undefined;
    };
    const down = (event: PointerEvent) => {
      clear();
      if (event.pointerType !== "touch" || !event.isPrimary || !(event.target instanceof Element)) return;
      const element = event.target.closest("button, a[href], [role=button]");
      if (!element || element.matches(":disabled, [aria-disabled=true]")) return;
      element.setAttribute("data-lm-pressed", "");
      press = { element, id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const move = (event: PointerEvent) => {
      if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) clear();
    };
    const controller = new AbortController();
    const options = { capture: true, passive: true, signal: controller.signal };
    window.addEventListener("pointerdown", down, options);
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", clear, options);
    window.addEventListener("pointercancel", clear, options);
    window.addEventListener("blur", clear, options);
    window.addEventListener("pagehide", clear, options);
    return () => {
      controller.abort();
      clear();
    };
  }, []);
}
