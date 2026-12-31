/** 列表恢复可能早于卡片排版完成。只在位置被短页截断时补位，用户操作立即接管。 */
export function restoreListScroll(top: number) {
  let frame = 0;
  let retry: number | undefined;
  let observer: ResizeObserver | undefined;
  const events = ["pointerdown", "touchstart", "wheel", "keydown"] as const;
  function cancel() {
    window.cancelAnimationFrame(frame);
    window.clearTimeout(retry);
    observer?.disconnect();
    for (const event of events) window.removeEventListener(event, cancel, true);
  }
  function restore() {
    if (Math.abs(window.scrollY - top) >= 1) window.scrollTo(0, top);
  }
  for (const event of events) window.addEventListener(event, cancel, { capture: true, passive: true });
  function ready() {
    return top <= 0 || document.documentElement.scrollHeight >= top + window.innerHeight - 1;
  }
  frame = window.requestAnimationFrame(() => {
    if (ready()) {
      cancel();
      restore();
      return;
    }
    // 瀑布流在首轮布局后才有完整行高，页面足够高时立即恢复。
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        if (!ready()) return;
        cancel();
        restore();
      });
      observer.observe(document.body);
    }
    retry = window.setTimeout(() => {
      cancel();
      restore();
    }, 150);
  });
  return cancel;
}

/** 跳转中框架会重置滚动位置，冻结离开瞬间的值。每个列表保留自己的快照。 */
export function trackListScroll(scroll: { current: number }, navigating: { current: boolean }) {
  const onScroll = () => {
    if (!navigating.current) scroll.current = window.scrollY;
  };
  window.addEventListener("scroll", onScroll, { passive:true });
  return () => window.removeEventListener("scroll", onScroll);
}
