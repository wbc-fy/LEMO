import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

interface Drag {
  sheet: HTMLElement;
  pointer: number;
  start: number;
  height: number;
  moved: boolean;
}

// 仅详情抽屉启用。拖动时直接更新高度，松手后按实际内容高度吸附。
export function useDetailPull() {
  const [position, setPosition] = useState({ full: false });
  const drag = useRef<Drag | null>(null);
  const previous = useRef<{ sheet: HTMLElement; height: number } | null>(null);
  const animation = useRef<Animation | null>(null);
  const suppressClick = useRef(false);

  function settle(sheet: HTMLElement, full: boolean) {
    previous.current = { sheet, height: sheet.getBoundingClientRect().height };
    setPosition({ full });
  }

  useLayoutEffect(() => {
    const from = previous.current;
    if (!from) return;
    previous.current = null;
    const { sheet, height } = from;
    sheet.style.removeProperty("--pull-height");
    animation.current?.cancel();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const end = sheet.getBoundingClientRect().height;
    animation.current = sheet.animate(
      [{ height: height + "px", maxHeight: "100dvh" }, { height: end + "px", maxHeight: "100dvh" }],
      { duration: 220, easing: "cubic-bezier(.2,.8,.25,1)" },
    );
  }, [position]);

  function start(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const sheet = event.currentTarget.closest<HTMLElement>('[role="dialog"]');
    if (!sheet) return;
    suppressClick.current = false;
    // 全屏后图片区域交回原生滚动和灯箱，只有顶部把手能收起抽屉。
    if (position.full && event.currentTarget.tagName !== "BUTTON") return;
    drag.current = {
      sheet, pointer: event.pointerId, start: event.clientY,
      height: sheet.getBoundingClientRect().height, moved: false,
    };
    // 保留原始点击目标，让短按图片和原图按钮仍能打开灯箱。
    (event.target as Element).setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const dy = current.start - event.clientY;
    if (!current.moved && Math.abs(dy) < 6) return;
    current.moved = true;
    animation.current?.cancel();
    const height = current.height + (position.full ? Math.min(0, dy) : Math.max(0, dy));
    current.sheet.style.setProperty("--pull-height", Math.max(current.height * .55, height) + "px");
  }

  function finish(event: PointerEvent<HTMLElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    drag.current = null;
    if (!current.moved) return;
    suppressClick.current = true;
    const dy = current.start - event.clientY;
    const commit = event.type === "pointerup" && Math.abs(dy) >= 40;
    settle(current.sheet, commit ? dy > 0 : position.full);
  }

  return {
    full: position.full,
    toggle(event: MouseEvent<HTMLButtonElement>) {
      const sheet = event.currentTarget.closest<HTMLElement>('[role="dialog"]');
      if (sheet) settle(sheet, !position.full);
    },
    gestures: {
      onPointerDown: start, onPointerMove: move, onPointerUp: finish, onPointerCancel: finish,
      onLostPointerCapture: finish,
      onClickCapture(event: MouseEvent<HTMLElement>) {
        if (suppressClick.current && event.detail) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}
