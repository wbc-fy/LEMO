import { preferences } from "./experience";
import { installedApp } from "./appVersion";

// 只累计当前页面生命周期的数字，禁止采集错误正文、堆栈、地址、账号与输入内容。
const empty = () => ({ script: 0, promise: 0, render: 0, response: 0, paint: 0, scrollFrames: 0, slowFrames: 0, longest: 0 });
let counters = empty();
export function clearDiagnostics() { counters = empty(); }
export function countError(kind: "script" | "promise" | "render") {
  if (preferences().diagnostics) counters[kind]++;
}

// 只在滚动期间取样主线程绘制回调。回调间隔不等于屏幕实际呈现的帧率。
function monitorScroll() {
  let frame = 0;
  let lastScroll = 0;
  let previous: number | undefined;
  function sample(now: number) {
    frame = 0;
    if (document.hidden) return reset();
    if (previous !== undefined) {
      const gap = now - previous;
      counters.scrollFrames++;
      if (gap >= 50) counters.slowFrames++;
      counters.longest = Math.max(counters.longest, Math.round(gap));
    }
    if (now - lastScroll < 100) {
      previous = now;
      frame = requestAnimationFrame(sample);
    } else previous = undefined;
  }
  function scroll() {
    if (document.hidden) return;
    lastScroll = performance.now();
    if (!frame) frame = requestAnimationFrame(sample);
  }
  function reset() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    previous = undefined;
  }
  window.addEventListener("scroll", scroll, { passive: true });
  document.addEventListener("visibilitychange", reset);
  return () => {
    reset();
    window.removeEventListener("scroll", scroll);
    document.removeEventListener("visibilitychange", reset);
  };
}

export function monitorPage() {
  const stopScroll = monitorScroll();
  const error = () => countError("script");
  const rejection = () => countError("promise");
  window.addEventListener("error", error);
  window.addEventListener("unhandledrejection", rejection);
  let observer: PerformanceObserver | undefined;
  try {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (nav) counters.response = Math.round(nav.responseStart);
    observer = new PerformanceObserver(list => {
      if (!preferences().diagnostics) return;
      for (const entry of list.getEntries()) counters.paint = Math.round(entry.startTime);
    });
    observer.observe({ type: "largest-contentful-paint", buffered: true });
  } catch { /* 旧版 WebView 可能没有性能接口 */ }
  return () => {
    window.removeEventListener("error", error);
    window.removeEventListener("unhandledrejection", rejection);
    stopScroll();
    observer?.disconnect();
    clearDiagnostics();
  };
}

export function diagnosticReport() {
  if (!preferences().diagnostics) return "";
  const time = (ms: number) => ms ? ms + " ms" : "暂无数据";
  return [
    "乐模 · " + (installedApp(navigator.userAgent)?.name ?? "网页版"),
    "首字节耗时 " + time(counters.response),
    "最大内容绘制 " + time(counters.paint),
    "滚动时绘制间隔 ≥ 50 ms：" + counters.slowFrames + " / " + counters.scrollFrames,
    "最长绘制间隔 " + time(counters.longest),
    "脚本异常 " + counters.script + " 次",
    "异步异常 " + counters.promise + " 次",
    "渲染异常 " + counters.render + " 次",
  ].join("\n");
}
