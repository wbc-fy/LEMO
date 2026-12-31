import { useEffect } from "react";

export function useDismiss(active: boolean, inside: (target: Element) => boolean, toggle: (next: boolean) => void, restore?: () => void) {
  useEffect(() => {
    if (!active) return;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Element && !inside(e.target)) toggle(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) {
        toggle(false);
        restore?.();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [active, inside, toggle, restore]);
}
