"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes } from "react";
import Cover from "@/components/ui/Cover";
import { IconArrowDown, IconArrowUp, IconEdit, IconTrash } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import type { OwnedModel } from "@/lib/types";
import type { CabinetDataApi } from "./useCabinetData";
import s from "./gallery.module.css";

interface Press {
  timer: number;
  pointer: number;
  x: number;
  y: number;
}

// 整个网格只跟踪一根手指，保持浏览器原生滚动。补图区域同样支持长按。
export function useTileActions(data: CabinetDataApi, enabled: boolean) {
  const [active, setActive] = useState<OwnedModel | null>(null);
  const press = useRef<Press | null>(null);
  const skipClick = useRef(false);
  const trigger = useRef<HTMLButtonElement | null>(null);

  function cancel() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("scroll", cancel, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("scroll", cancel, true);
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, [enabled]);

  function open(model: OwnedModel, button: HTMLButtonElement) {
    cancel();
    skipClick.current = true;
    trigger.current = button;
    setActive(model);
  }

  function bind(model: OwnedModel): ButtonHTMLAttributes<HTMLButtonElement> | undefined {
    if (!enabled) return;
    return {
      "aria-keyshortcuts": "Shift+F10",
      title: "长按或右键打开藏品操作",
      onPointerDown(event) {
        cancel();
        if (!event.isPrimary || event.button !== 0) return;
        skipClick.current = false;
        const button = event.currentTarget;
        press.current = {
          pointer: event.pointerId, x: event.clientX, y: event.clientY,
          timer: window.setTimeout(() => {
            if (button.isConnected) open(model, button);
          }, 500),
        };
      },
      onPointerMove(event) {
        const start = press.current;
        if (start?.pointer === event.pointerId &&
            Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) {
          skipClick.current = true;
          cancel();
        }
      },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onContextMenu(event) {
        event.preventDefault();
        if (event.button === 2 || press.current) open(model, event.currentTarget);
      },
      onKeyDown(event) {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          event.preventDefault();
          open(model, event.currentTarget);
        }
      },
      onClickCapture(event) {
        if (event.detail && skipClick.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    };
  }

  const pinned = active && data.pinned.has(active.id);
  const menu = enabled && active && (
    <Sheet open title="藏品操作" className={s.quickSheet} onClose={() => setActive(null)}
      returnFocus={() => trigger.current?.focus({ preventScroll: true })}>
      <div className={s.summary}>
        <div><Cover cover={active.cover} ratio="1-1" artSize={24} /></div>
        <strong>{active.modelName}</strong>
      </div>
      <div className={s.commands}>
        <button type="button" onClick={() => { setActive(null); data.togglePin(active); }}>
          {pinned ? <IconArrowDown size={19} /> : <IconArrowUp size={19} />}
          {pinned ? "取消置顶" : "置顶"}
          <small>仅本机列表</small>
        </button>
        <button type="button" onClick={() => { setActive(null); data.onEditModel(active); }}>
          <IconEdit size={19} />编辑藏品
        </button>
        <button type="button" onClick={async () => { await data.onDeleted(active); setActive(null); }}>
          <IconTrash size={19} />删除藏品
        </button>
      </div>
    </Sheet>
  );
  return { bind, menu };
}
