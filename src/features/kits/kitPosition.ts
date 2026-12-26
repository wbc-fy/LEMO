export type KitPosition = { y: number; anchor?: { href: string; top: number } };

// 报价可能晚于列表到达，列表上方的卡片增高后仍让原型号留在点击位置。
export function restoreKitPosition(grid: HTMLElement, position: KitPosition, restored: () => void) {
  const { anchor, y } = position;
  const link = anchor && Array.from(grid.querySelectorAll<HTMLAnchorElement>("a.lm-library-open"))
    .find(item => item.href === anchor.href);
  const events = ["pointerdown", "touchstart", "wheel", "keydown"];
  let frame = 0;
  let timer = 0;
  const observer = link && typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
  function stop(event?: Event) {
    if (event) restored();
    observer?.disconnect();
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    for (const type of events) window.removeEventListener(type, stop, true);
  }
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const top = link?.isConnected && anchor ? window.scrollY + link.getBoundingClientRect().top - anchor.top : y;
      if (Math.abs(window.scrollY - top) >= 1) window.scrollTo({ top, behavior: "instant" });
      restored();
    });
  }
  schedule();
  if (observer) {
    observer.observe(grid);
    for (const type of events) window.addEventListener(type, stop, { capture: true, passive: true });
    timer = window.setTimeout(stop, 3500);
  }
  return stop;
}
