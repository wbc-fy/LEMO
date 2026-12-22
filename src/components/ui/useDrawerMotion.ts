import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import { resolveDrawerDrag, type DrawerLevel } from "./drawerGesture";

interface Drag {
  id: number;
  y: number;
  x: number;
  time: number;
  height: number;
  moved: boolean;
  pull: boolean;
  recent: { y: number; time: number }[];
  frame: number;
  cancel: () => void;
}

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// 拖动只写每帧的高度。换档后重新测量，兼容内容自适应高度和不同的全屏布局。
export function useDrawerMotion(
  level: DrawerLevel,
  change: (next: DrawerLevel) => void,
  options: { onDrag?: (active: boolean) => void; dismiss?: () => void; dismissFromFull?: boolean },
) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const from = useRef<number | null>(null);
  const animation = useRef<Animation | null>(null);
  const suppress = useRef(false);

  function animate(start: number) {
    const el = ref.current;
    if (!el) return;
    animation.current?.cancel();
    el.style.removeProperty("--drawer-height");
    delete el.dataset.dragging;
    if (reduced()) return;
    const end = el.getBoundingClientRect().height;
    if (Math.abs(end - start) < 1) return;
    animation.current = el.animate(
      [{ height: start + "px", maxHeight: "100dvh" }, { height: end + "px", maxHeight: "100dvh" }],
      { duration: end < start ? 155 : 300, easing: "cubic-bezier(.22,.68,.22,1)" },
    );
  }

  useLayoutEffect(() => {
    if (from.current !== null) animate(from.current);
    from.current = null;
  }, [level]);

  function settle(next: DrawerLevel) {
    const el = ref.current;
    if (!el) return;
    const start = el.getBoundingClientRect().height;
    if (options.dismissFromFull && level === "full" && next === "open") next = "collapsed";
    if (level === next) return animate(start);
    if (next === "collapsed" && options.dismiss) {
      if (reduced()) return options.dismiss();
      const exit = el.animate([{ transform: "translateY(0)" }, { transform: "translateY(100%)" }],
        { duration: 135, easing: "ease-in", fill: "forwards" });
      animation.current = exit;
      const dismiss = options.dismiss;
      exit.onfinish = () => {
        dismiss();
        // 多步表单下拉可能只返回上一步，清理仍在复用的面板上的退场状态。
        requestAnimationFrame(() => {
          if (!el.isConnected || animation.current !== exit) return;
          exit.cancel();
          delete el.dataset.dragging;
          el.style.removeProperty("--drawer-height");
        });
      };
      return;
    }
    from.current = start;
    change(next);
  }

  function start(event: PointerEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    suppress.current = false;
    const pull = !!target.closest("[data-drawer-pull]") && !target.closest("[data-scrolled]");
    if ((!pull && !target.closest("[data-drawer-grip]")) ||
        (target.closest("button,a,input,select,textarea") && !target.closest("[data-drawer-action]"))) return;
    const el = ref.current!;
    drag.current = {
      id: event.pointerId, y: event.clientY, x: event.clientX, time: event.timeStamp,
      height: el.getBoundingClientRect().height, moved: false, frame: 0, cancel, pull,
      recent: [{ y: event.clientY, time: event.timeStamp }],
    };
    target.setPointerCapture(event.pointerId);
    window.addEventListener("blur", cancel);
  }

  function move(event: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    let dy = event.clientY - d.y;
    if (d.pull) {
      d.recent.push({ y: event.clientY, time: event.timeStamp });
      while (d.recent[0].time < event.timeStamp - 70) d.recent.shift();
      const dx = Math.abs(event.clientX - d.x);
      if (!d.moved) {
        if (Math.max(dx, Math.abs(dy)) < 10) return;
        if (dy < dx * 1.4 || event.timeStamp - d.time > 450 || window.getSelection()?.isCollapsed === false) {
          // 指针捕获后，上滑或横滑结束仍可能合成点击，避免误开原图。
          suppress.current = true;
          return cancel();
        }
      }
      dy = Math.max(0, dy - 10);
    }
    if (!d.moved) {
      if (Math.abs(dy) < 6 || Math.abs(dy) < Math.abs(event.clientX - d.x)) return;
      d.moved = true;
      ref.current!.dataset.dragging = "true";
      ref.current!.style.setProperty("--drawer-height", d.height + "px");
      options.onDrag?.(true);
      animation.current?.cancel();
    }
    cancelAnimationFrame(d.frame);
    d.frame = requestAnimationFrame(() => {
      const height = level === "collapsed" ? Math.max(d.height, d.height - dy) : Math.max(64, d.height - dy);
      ref.current?.style.setProperty("--drawer-height", height + "px");
    });
  }

  function clear() {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    window.removeEventListener("blur", d.cancel);
    cancelAnimationFrame(d.frame);
    if (d.moved) options.onDrag?.(false);
    return d;
  }
  function cancel() {
    if (clear()?.moved) settle(level);
  }
  useLayoutEffect(() => () => {
    clear();
    animation.current?.cancel();
  }, [level]);

  function finish(event: PointerEvent<HTMLElement>) {
    if (event.pointerId !== drag.current?.id) return;
    const d = clear();
    if (!d?.moved) return;
    suppress.current = true;
    if (d.pull) {
      const dy = event.clientY - d.y;
      // 只看松手前的下甩速度，起步慢不影响收起，停住再松手也不会误关。
      const flick = dy >= 20 && d.recent.some(point => {
        const dt = event.timeStamp - point.time;
        const travel = event.clientY - point.y;
        return dt > 0 && dt <= 70 && travel >= 12 && travel / dt >= 0.55;
      });
      const commit = dy >= 64 || flick;
      return settle(event.type === "pointerup" && commit ? (level === "full" ? "open" : "collapsed") : level);
    }
    settle(event.type === "pointerup"
      ? resolveDrawerDrag(level, event.clientY - d.y, event.timeStamp - d.time)
      : level);
  }

  return {
    ref,
    toggle: () => settle(level === "full" ? "open" : "full"),
    gestures: {
      onPointerDown: start, onPointerMove: move, onPointerUp: finish,
      onPointerCancel: finish, onLostPointerCapture: finish,
      onClickCapture(event: MouseEvent<HTMLElement>) {
        if (suppress.current && event.detail) {
          event.preventDefault();
          event.stopPropagation();
          suppress.current = false;
        }
      },
    },
  };
}
