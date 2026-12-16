import { defaultTaste, type FeedTaste } from "./recommend";
import { persistedUserId } from "@/lib/pocketbase";

// 仅在当前文档内短暂保留一个首页位置，不持久化内容、搜索词或用户标识。
let last: { owner: string | null; at: number; tab: string; category: string; y: number; taste: FeedTaste } | undefined;

export function rememberHome(tab: string, category: string, y: number, taste = defaultTaste) {
  last = { owner: persistedUserId(), at: Date.now(), tab, category, y, taste };
}

export function previousHome() {
  if (!last || last.owner !== persistedUserId() || Date.now() - last.at > 30 * 60_000) {
    last = undefined;
  }
  return last;
}

// 异步频道先挂骨架，内容撑开后再补齐位置。用户接管滚动时立即停止。
export function resumeScroll(y: number) {
  const events = ["pointerdown", "touchstart", "wheel", "keydown"];
  let frame = 0;
  let timeout = 0;
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
  function stop() {
    observer?.disconnect();
    cancelAnimationFrame(frame);
    window.clearTimeout(timeout);
    for (const event of events) window.removeEventListener(event, stop, true);
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      window.scrollTo({ top: y, behavior: "instant" });
      if (Math.abs(window.scrollY - y) < 2) stop();
    });
  }
  for (const event of events) window.addEventListener(event, stop, { capture: true, passive: true });
  timeout = window.setTimeout(stop, 3500);
  observer?.observe(document.body);
  schedule();
  return stop;
}
