"use client";

/**
 * 底部抽屉 Sheet（规范 §04.1 / §04.2）—— M3：Radix Dialog 实现
 * - 外部 API 不变（open/onClose/title/headerExtra/children/className），调用方零改动
 * - Radix 提供：Portal 渲染、焦点陷阱与关闭后焦点归还、Escape/遮罩点击关闭、
 *   body 滚动锁定、role/aria-modal 自动接线（首版手写的这些逻辑移除）
 * - 全局约束不变：模态窗口禁止多层嵌套 —— 同一时刻只允许一个 Sheet，由页面层保证
 * - 视觉不变：沿用 lm-sheet* 全局类与进出场动画（挂到 Radix 的 Overlay/Content 上）
 */
import * as Dialog from "@radix-ui/react-dialog";
import { useRef, type ComponentProps, type PointerEvent, type ReactNode } from "react";
import { IconClose } from "@/components/ui/Icons";
import { cn } from "@/lib/utils";

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  /** 标题右侧操作区（如"完成"按钮） */
  headerExtra?: ReactNode;
  children: ReactNode;
  className?: string;
  onCloseAutoFocus?: ComponentProps<typeof Dialog.Content>["onCloseAutoFocus"];
  swipeToClose?: boolean;
}

export default function Sheet({ open, onClose, title, headerExtra, children, className, onCloseAutoFocus, swipeToClose = false }: SheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ pointer: number; y: number; time: number } | null>(null);

  function endDrag(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const start = gesture.current;
    if (!start || start.pointer !== event.pointerId) return;
    const distance = event.clientY - start.y;
    const elapsed = Math.max(1, performance.now() - start.time);
    gesture.current = null;
    if (!cancelled && (distance > 92 || (distance > 42 && distance / elapsed > 0.55))) {
      onClose();
      return;
    }
    panel.current?.removeAttribute("data-dragging");
    panel.current?.style.removeProperty("--lm-sheet-drag");
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        {/* 遮罩：Radix 内置点击关闭 */}
        <Dialog.Overlay className="lm-sheet-mask" />
        <Dialog.Content
          className={cn("lm-sheet", swipeToClose && "lm-sheet--swipe", className)}
          ref={panel}
          onCloseAutoFocus={onCloseAutoFocus}
          aria-label={typeof title === "string" ? undefined : "抽屉面板"}
        >
          {swipeToClose ? (
            <div className="lm-sheet__grab" aria-hidden
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                gesture.current = { pointer: event.pointerId, y: event.clientY, time: performance.now() };
                event.currentTarget.setPointerCapture(event.pointerId);
                panel.current?.setAttribute("data-dragging", "");
              }}
              onPointerMove={(event) => {
                const start = gesture.current;
                if (start?.pointer !== event.pointerId) return;
                panel.current?.style.setProperty("--lm-sheet-drag", `${Math.max(0, event.clientY - start.y)}px`);
              }}
              onPointerUp={(event) => endDrag(event)}
              onPointerCancel={(event) => endDrag(event, true)}
              onLostPointerCapture={(event) => endDrag(event, true)}>
              <span className="lm-sheet__handle" />
            </div>
          ) : <div className="lm-sheet__handle" aria-hidden />}
          {(title || headerExtra) && (
            <div className="lm-sheet__header">
              {/* Radix 要求 Title 存在（读屏播报抽屉名称）；无标题时视觉隐藏兜底 */}
              <Dialog.Title className={cn("lm-sheet__title", !title && "lm-sr-only")}>
                {title ?? "抽屉面板"}
              </Dialog.Title>
              <Dialog.Description className="lm-sr-only">
                底部抽屉面板，按 Escape 或点击遮罩可关闭
              </Dialog.Description>
              <div className="lm-row">
                {headerExtra}
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="lm-icon-btn"
                    aria-label="关闭"
                    style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                  >
                    <IconClose size={17} strokeWidth={2} />
                  </button>
                </Dialog.Close>
              </div>
            </div>
          )}
          {/* 无头部时同样满足 Radix 的 Title/Description 要求 */}
          {!title && !headerExtra && (
            <>
              <Dialog.Title className="lm-sr-only">抽屉面板</Dialog.Title>
              <Dialog.Description className="lm-sr-only">
                底部抽屉面板，按 Escape 或点击遮罩可关闭
              </Dialog.Description>
            </>
          )}
          <div className="lm-sheet__body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
