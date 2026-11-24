"use client";

import { useEffect } from "react";

/** 可滚动区域里的原生 :active 有时要等到抬手才生效。仅补触摸样式，点击仍交给浏览器。
 *  卡面（.lm-note/.lm-card）两段时机（2026-11-24 王睿令「拖动不亮、快 tap 不留半圆」）：
 *  - down 只挂候选 + 90ms 定时器：移动 >8px 直接取消（拖动全程不亮）；
 *    按住超 90ms 才亮（长按反馈保留晕开）。
 *  - up 判 tap 且没亮过 → 满罩瞬现（data-lm-tap 跳过晕开）120ms 后摘属性淡出；
 *    导航截断时看到的是整卡淡暗，不是被截断的灰圆。
 *  按钮等非卡面保持 down 立即反馈。 */
export function useTouchPress() {
  useEffect(() => {
    type Press = {
      element: Element;
      id: number;
      x: number;
      y: number;
      card: boolean;
      shown: boolean;
      moved: boolean;
      timer?: number;
    };
    let press: Press | undefined;
    const clear = () => {
      if (press?.timer) window.clearTimeout(press.timer);
      press?.element.removeAttribute("data-lm-pressed");
      press?.element.removeAttribute("data-lm-tap");
      press = undefined;
    };
    const down = (event: PointerEvent) => {
      clear();
      if (event.pointerType !== "touch" || !event.isPrimary || !(event.target instanceof Element)) return;
      const element = event.target.closest("button, a[href], [role=button]");
      if (!element || element.matches(":disabled, [aria-disabled=true]")) return;
      const card = element.matches(".lm-note, .lm-card");
      press = { element, id: event.pointerId, x: event.clientX, y: event.clientY, card, shown: false, moved: false };
      if (card) {
        press.timer = window.setTimeout(() => {
          if (press && !press.moved) {
            press.element.setAttribute("data-lm-pressed", "");
            press.shown = true;
          }
        }, 90);
      } else {
        element.setAttribute("data-lm-pressed", "");
        press.shown = true;
      }
    };
    const move = (event: PointerEvent) => {
      if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) {
        press.moved = true;
        clear();
      }
    };
    const up = (event: PointerEvent) => {
      const p = press;
      clear();
      if (p && p.id === event.pointerId && p.card && !p.moved && !p.shown) {
        p.element.setAttribute("data-lm-pressed", "");
        p.element.setAttribute("data-lm-tap", "");
        window.setTimeout(() => {
          // 只摘自己这次 flash：期间若起了新按压（无 tap 标）不误伤
          if (p.element.hasAttribute("data-lm-tap")) {
            p.element.removeAttribute("data-lm-pressed");
            p.element.removeAttribute("data-lm-tap");
          }
        }, 120);
      }
    };
    const controller = new AbortController();
    const options = { capture: true, passive: true, signal: controller.signal };
    window.addEventListener("pointerdown", down, options);
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", up, options);
    window.addEventListener("pointercancel", clear, options);
    window.addEventListener("blur", clear, options);
    window.addEventListener("pagehide", clear, options);
    return () => {
      controller.abort();
      clear();
    };
  }, []);
}