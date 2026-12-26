"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import ReviewImage from "@/components/ui/ReviewImage";
import { IconClose } from "@/components/ui/Icons";
import s from "./album.module.css";

type Drag = { from: number; to: number; dx: number; dy: number; slots: DOMRect[] };
type Props = {
  names: string[];
  title: string;
  thumbnail: (name: string) => string;
  editable: boolean;
  busy: boolean;
  ranks?: number[];
  open: (index: number) => void;
  remove: (index: number) => void;
  reorder: (names: string[]) => Promise<void>;
};

export default function AlbumTiles({ names, title, thumbnail, editable, busy, ranks, open, remove, reorder }: Props) {
  const [saving, setSaving] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const suppress = useRef(false);
  const signature = names.join("/");
  useEffect(() => () => stop.current?.(), [signature, editable, busy]);

  function move(from: number, to: number) {
    if (to < 0 || to >= names.length || from === to) return;
    const next = names.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    // 松手即显示新顺序，网络较慢时不先弹回原位。
    setSaving(next);
    void reorder(next).finally(() => setSaving(null));
  }

  function start(event: PointerEvent<HTMLButtonElement>, from: number) {
    suppress.current = false;
    if (!editable || busy || !event.isPrimary || event.button !== 0 || names.length < 2) return;
    stop.current?.();
    const button = event.currentTarget;
    const grid = button.closest<HTMLElement>("[data-album-grid]")!;
    const { pointerId, clientX: x, clientY: y } = event;
    const rects = () => Array.from(grid.querySelectorAll<HTMLElement>("[data-album-slot]"), el => el.getBoundingClientRect());
    let active: Drag | null = null;
    const timer = window.setTimeout(() => {
      suppress.current = true;
      active = { from, to: from, dx: 0, dy: 0, slots: rects() };
      setDrag(active);
    }, 360);

    // 长按成立前仍交给浏览器滚动。成立后只拦截本次单指拖动。
    function touch(e: TouchEvent) {
      if (e.touches.length !== 1) return cancel();
      if (active && e.cancelable) e.preventDefault();
    }
    function track(e: globalThis.PointerEvent) {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - x, dy = e.clientY - y;
      if (!active) {
        if (Math.hypot(dx,dy) > 9) { suppress.current = true; cancel(); }
        return;
      }
      const to = active.slots.findIndex(r => e.clientX >= r.left-2 && e.clientX <= r.right+2 &&
        e.clientY >= r.top-2 && e.clientY <= r.bottom+2);
      active = { ...active, dx, dy, to: to < 0 ? from : to };
      setDrag(active);
    }
    function finish(e: globalThis.PointerEvent) {
      if (e.pointerId !== pointerId) return;
      const to = active?.to;
      cancel();
      if (to !== undefined) move(from,to);
    }
    function cancel() {
      clearTimeout(timer);
      stop.current = null;
      grid.removeEventListener("touchmove",touch);
      window.removeEventListener("pointermove",track);
      window.removeEventListener("pointerup",finish);
      window.removeEventListener("pointercancel",cancel);
      window.removeEventListener("blur",cancel);
      window.removeEventListener("resize",cancel);
      button.removeEventListener("lostpointercapture",cancel);
      if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
      if (active) setDrag(null);
    }
    stop.current = cancel;
    button.setPointerCapture(pointerId);
    grid.addEventListener("touchmove",touch,{ passive:false });
    window.addEventListener("pointermove",track);
    window.addEventListener("pointerup",finish);
    window.addEventListener("pointercancel",cancel);
    window.addEventListener("blur",cancel);
    window.addEventListener("resize",cancel);
    button.addEventListener("lostpointercapture",cancel);
  }

  return <>{(saving ?? names).map((name,i) => {
    const held = drag?.from === i;
    const rank = ranks?.[i] ?? -1;
    let transform: string | undefined;
    if (drag) {
      const {from,to,slots} = drag;
      const other = i > from && i <= to ? i-1 : i < from && i >= to ? i+1 : i;
      if (held) transform = "translate3d("+drag.dx+"px,"+drag.dy+"px,0)";
      else if (other !== i) transform = "translate3d("+(slots[other].left-slots[i].left)+"px,"+(slots[other].top-slots[i].top)+"px,0)";
    }
    return <div key={name} data-album-slot data-moving={!!drag || undefined} className={s.slot}>
      <div className={s.moving} data-held={held || undefined} style={{ transform }}>
        <button type="button" disabled={busy} aria-pressed={ranks ? rank>=0 : undefined}
          aria-label={(ranks?"选择":"查看")+title+"第"+(i+1)+"张"}
          onPointerDown={e=>start(e,i)} onContextMenu={e=>{if(editable)e.preventDefault();}}
          onKeyDown={e=>{
            if (!editable || !e.altKey || !["ArrowLeft","ArrowRight"].includes(e.key)) return;
            e.preventDefault();
            move(i, i+(e.key==="ArrowLeft"?-1:1));
          }}
          onClick={e=>{if (!suppress.current || !e.detail) open(i);}}>
          <ReviewImage src={thumbnail(name)} alt="" loading="lazy" decoding="async" draggable={false} />
          {ranks && <span>{rank>=0 ? rank+1 : ""}</span>}
        </button>
        {editable && !drag && <button type="button" className={s.removePhoto} aria-label={"删除"+title+"第"+(i+1)+"张照片"}
          disabled={busy} onClick={()=>remove(i)}><IconClose size={15}/></button>}
      </div>
    </div>;
  })}</>;
}
