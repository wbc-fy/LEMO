"use client";

import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import Button from "@/components/ui/Button";
import { IconMore } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";

interface Press {
  pointerId: number;
  x: number;
  y: number;
  timer: number;
}

export function useCommentLongPress(open: (id: string, trigger: HTMLElement | null) => void) {
  const press = useRef<Press | null>(null);

  const clear = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };

  useEffect(() => {
    window.addEventListener("scroll", clear, { passive: true, capture: true });
    return () => {
      window.removeEventListener("scroll", clear, true);
      clear();
    };
  }, []);

  return (id: string) => ({
    "data-comment-press": id,
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const target = event.target as Element;
      if (target.closest("[data-comment-press]") !== event.currentTarget) return;
      if (!event.isPrimary || event.pointerType === "mouse" ||
        window.matchMedia("(min-width: 960px)").matches ||
        target.closest("button, a, summary, input, textarea")) return;
      const trigger = event.currentTarget.querySelector<HTMLButtonElement>("[data-comment-actions]");
      if (!trigger) return;
      clear();
      const { pointerId, clientX: x, clientY: y } = event;
      press.current = {
        pointerId, x, y,
        timer: window.setTimeout(() => open(id, trigger), 520),
      };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const pending = press.current;
      if (pending?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 10) clear();
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu(event: MouseEvent<HTMLElement>) {
      if (press.current) event.preventDefault();
    },
  });
}

export function CommentMoreButton({ onOpen }: { onOpen: (trigger: HTMLButtonElement) => void }) {
  return (
    <span className="lm-cmt__more-action">
      <button
        type="button"
        className="lm-icon-btn"
        data-comment-actions
        aria-label="评论操作"
        aria-haspopup="dialog"
        onClick={(event) => onOpen(event.currentTarget)}
      >
        <IconMore size={18} aria-hidden />
      </button>
    </span>
  );
}

export function CommentActionsSheet({
  open, canDelete, onClose, onAction, returnFocus,
}: {
  open: boolean;
  canDelete: boolean;
  onClose: () => void;
  onAction: () => void;
  returnFocus: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="评论操作" returnFocus={returnFocus}>
      <div className="lm-col" style={{ gap: 8 }}>
        <Button block variant={canDelete ? "danger" : "soft"} onClick={onAction}>
          {canDelete ? "删除评论" : "举报评论"}
        </Button>
        <Button block variant="secondary" onClick={onClose}>取消</Button>
      </div>
    </Sheet>
  );
}
