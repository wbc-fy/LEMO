// 资料库、想买清单和同系列共用一个观察器。进入预加载区后立即解除观察。
const pending = new Map<Element, () => void>();
let observer: IntersectionObserver | undefined;

function remove(node: Element) {
  if (!pending.delete(node)) return;
  observer?.unobserve(node);
  if (!pending.size) {
    observer?.disconnect();
    observer = undefined;
  }
}

export function watchNearCover(node: Element, show: () => void) {
  if (typeof IntersectionObserver === "undefined") {
    show();
    return;
  }
  observer ??= new IntersectionObserver((entries, source) => {
    if (source !== observer) return;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const reveal = pending.get(entry.target);
      remove(entry.target);
      reveal?.();
    }
  }, { rootMargin: "360px 0px" });
  pending.set(node, show);
  observer.observe(node);
  return () => remove(node);
}
