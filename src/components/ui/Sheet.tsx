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
import { type ReactNode } from "react";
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
  returnFocus?: () => void;
}

export default function Sheet({ open, onClose, title, headerExtra, children, className, returnFocus }: SheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        {/* 遮罩：Radix 内置点击关闭 */}
        <Dialog.Overlay className="lm-sheet-mask" />
        <Dialog.Content
          className={cn("lm-sheet", className)}
          onCloseAutoFocus={returnFocus ? (event) => {
            event.preventDefault();
            returnFocus();
          } : undefined}
          aria-label={typeof title === "string" ? undefined : "抽屉面板"}
        >
          <div className="lm-sheet__handle" aria-hidden />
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
