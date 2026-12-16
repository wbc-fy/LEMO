"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gestureDirection, gestureReady, type Gesture } from "@/lib/mobileGesture";
import { monitorPage } from "@/lib/diagnostics";
import { preferences, watchPreferences } from "@/lib/experience";
import dynamic from "next/dynamic";
import { androidBridge } from "@/lib/nativePush";
import NetworkStatus from "./NetworkStatus";

const LiveAlerts = dynamic(() => import("@/features/notifications/LiveAlerts"), { ssr: false });

function scrollsSeparately(node: Element) {
  for (let el: Element | null = node; el && el.tagName !== "MAIN"; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) continue;
    const style = getComputedStyle(el);
    if ((el.scrollWidth > el.clientWidth && /auto|scroll/.test(style.overflowX)) ||
        (el.scrollHeight > el.clientHeight && /auto|scroll/.test(style.overflowY))) return true;
  }
  return false;
}

const canAnimate = () => !preferences().quiet && matchMedia("(prefers-reduced-motion: no-preference)").matches;
const roots = ["/", "/me", "/mod-parts", "/kits", "/cabinet"];

export default function MobileExperience({ pathname }: { pathname: string }) {
  const [alerts, setAlerts] = useState(false);
  useEffect(() => {
    if (androidBridge()) {
      void import("@/lib/pocketbase").then(async ({ pb, sessionUserId }) => {
        pb();
        // 等待本机异步会话恢复，避免冷启动时错过令牌轮换。
        await Promise.resolve();
        const owner = sessionUserId();
        if (owner) await (await import("@/features/notifications/androidSubscription")).readAndroid(owner);
      }).catch(() => { /* 令牌更新失败可在设置重试 */ });
    }
    let stop: (() => void) | undefined;
    const unsubscribe = watchPreferences(() => {
      const { quiet, diagnostics, liveAlerts } = preferences();
      setAlerts(liveAlerts);
      document.documentElement.toggleAttribute("data-lemo-quiet", quiet);
      if (diagnostics) stop ??= monitorPage();
      else { stop?.(); stop = undefined; }
    });
    return () => {
      unsubscribe();
      stop?.();
      document.documentElement.removeAttribute("data-lemo-quiet");
    };
  }, []);
  const previous = useRef(pathname);
  const returning = useRef(false);
  const [hint, setHint] = useState("");

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = pathname;
    const back = returning.current;
    returning.current = false;
    if (before === pathname || !canAnimate() || pathname.startsWith("/build/")) return;
    const switching = (before === "/kits" && pathname === "/mod-parts") ||
      (before === "/mod-parts" && pathname === "/kits");
    if (switching) {
      // 只移动新频道内容，品牌、搜索和底栏保持静止。
      const direction = pathname === "/kits" ? 1 : -1;
      const timing = { duration: 190, easing: "ease-out" };
      const content = document.querySelector(".lm-explore-header + .lm-page");
      const enter = content?.animate?.([
        { opacity: .55, translate: direction * 12 + "px 0" },
        { opacity: 1, translate: "0 0" },
      ], timing);
      const swap = document.querySelector(".lm-explore-switch svg")?.animate?.([
        { rotate: -direction * 180 + "deg" }, { rotate: "0deg" },
      ], timing);
      return () => { enter?.cancel(); swap?.cancel(); };
    }
    if (!matchMedia("(max-width: 959px)").matches) return;
    // 主容器只做淡入，避免 transform 改变吸底编辑栏的定位参照。
    const main = document.querySelector("main.lm-main");
    const fade = main?.animate?.([{ opacity: .68 }, { opacity: 1 }], { duration: 165, easing: "ease-out" });
    const title = roots.includes(pathname) ? null : main?.querySelector(".lm-topbar__title");
    const slide = title?.animate?.([{ translate: (back ? "-20px" : "20px") + " 0" }, { translate: "0 0" }],
      { duration: 210, easing: "ease-out" });
    return () => { fade?.cancel(); slide?.cancel(); };
  }, [pathname]);

  useEffect(() => {
    const pop = () => { returning.current = true; };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  useEffect(() => {
    const main = document.querySelector<HTMLElement>("main.lm-main");
    if (!main || pathname.startsWith("/build/")) return;
    const home = pathname === "/";
    const explore = pathname === "/mod-parts" || pathname === "/kits";
    let drag: { x: number; y: number; edge: boolean; pull: boolean; action?: Gesture } | null = null;
    const reset = () => { drag = null; setHint(""); };
    const blocked = () => document.querySelector('[role="dialog"], [role="alertdialog"]') ||
      document.activeElement?.matches('input,textarea,[contenteditable="true"]');
    const start = (event: TouchEvent) => {
      reset();
      const target = event.target;
      if (event.touches.length !== 1 || innerWidth >= 960 || blocked() || !(target instanceof Element) ||
          target.closest('button:not(.lm-list-item, [data-explore-swipe]),input,textarea,select,label,video,canvas,[contenteditable],[role="slider"],[role="tablist"],.lm-channelbar') ||
          scrollsSeparately(target)) return;
      const { clientX: x, clientY: y } = event.touches[0];
      const edge = x >= 18 && x <= 48 && !!main.querySelector("[data-lemo-back]");
      if (!edge && target.closest("button:not([data-explore-swipe])")) return;
      const plaza = home && !!main.querySelector<HTMLElement>("#lm-panel-plaza")?.getClientRects().length;
      const pull = scrollY <= 0 && (plaza || pathname === "/mod-parts");
      if (edge || home || explore || pull) drag = { x, y, edge, pull };
    };
    const move = (event: TouchEvent) => {
      if (!drag) return;
      if (event.touches.length !== 1) return reset();
      const dx = event.touches[0].clientX - drag.x;
      const dy = event.touches[0].clientY - drag.y;
      if (!drag.action) {
        if (Math.hypot(dx, dy) < 10) return;
        const action = gestureDirection(dx, dy, drag.edge, home || explore, drag.pull);
        if (!action) return reset();
        drag.action = action;
      }
      if (event.cancelable) event.preventDefault();
      const ready = gestureReady(drag.action, dx, dy, innerWidth);
      if (drag.action === "back") setHint(ready ? "松开返回" : "向右滑动返回");
      if (drag.action === "refresh") setHint(ready ? "松开刷新" : "下拉刷新");
    };
    const end = (event: TouchEvent) => {
      const current = drag;
      reset();
      if (!current?.action || event.touches.length || blocked()) return;
      const touch = event.changedTouches[0];
      if (!touch || !gestureReady(current.action, touch.clientX - current.x, touch.clientY - current.y, innerWidth)) return;
      if (event.cancelable) event.preventDefault();
      if (current.action === "back") main.querySelector<HTMLButtonElement>("[data-lemo-back]")?.click();
      else if (current.action === "refresh") {
        if (scrollY <= 0) window.dispatchEvent(new Event("lemo:pull-refresh"));
      } else if (explore) {
        main.querySelector<HTMLButtonElement>(`[data-explore-channel="${current.action}"]`)?.click();
      } else {
        const tabs = Array.from(main.querySelectorAll<HTMLButtonElement>('.lm-channelbar [role="tab"]'));
        const active = tabs.findIndex(tab => tab.ariaSelected === "true");
        if (active >= 0) tabs[active + (current.action === "next" ? 1 : -1)]?.click();
      }
    };
    main.addEventListener("touchstart", start, { passive: true });
    main.addEventListener("touchmove", move, { passive: false });
    main.addEventListener("touchend", end, { passive: false });
    main.addEventListener("touchcancel", reset);
    window.addEventListener("blur", reset);
    return () => {
      main.removeEventListener("touchstart", start);
      main.removeEventListener("touchmove", move);
      main.removeEventListener("touchend", end);
      main.removeEventListener("touchcancel", reset);
      window.removeEventListener("blur", reset);
      reset();
    };
  }, [pathname]);

  return <>
    {hint && <div className="lm-gesture-hint">{hint}</div>}
    <NetworkStatus />
    {alerts && <LiveAlerts />}
  </>;
}
