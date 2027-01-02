"use client";

/**
 * 底部抽屉 Sheet（规范 §04.1 / §04.2）—— M3：Radix Dialog 实现
 * - 默认自行管理全屏状态，内容需要切换布局时可通过 full/onFullChange 受控
 * - Radix 提供：Portal 渲染、焦点陷阱与关闭后焦点归还、Escape/遮罩点击关闭、
 *   body 滚动锁定、role/aria-modal 自动接线（首版手写的这些逻辑移除）
 * - 全局约束不变：模态窗口禁止多层嵌套 —— 同一时刻只允许一个 Sheet，由页面层保证
 * - 视觉不变：沿用 lm-sheet* 全局类与进出场动画（挂到 Radix 的 Overlay/Content 上）
 */
import { useBackLayer } from "./useBackLayer";
import { ActionBody, useDialogStep } from "./ActionDialog";
import * as Dialog from "@radix-ui/react-dialog";
import { useState, useLayoutEffect, type ReactNode } from "react";
import { IconClose } from "@/components/ui/Icons";
import { useDrawerMotion } from "@lemo/ui/useDrawerMotion";
import { cn } from "@/lib/utils";

interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** 多步表单的系统返回只退一步，显式关闭仍退出抽屉。 */
  onStepBack?: () => void;
  title?: ReactNode;
  /** 标题右侧操作区（如"完成"按钮） */
  headerExtra?: ReactNode | ((toggle: () => void) => ReactNode);
  toggleOnGrip?: boolean;
  hideClose?: boolean;
  full?: boolean;
  /** 全屏下拉直接退出，跳过半开。 */
  dismissFromFull?: boolean;
  onFullChange?: (full: boolean) => void;
  children: ReactNode;
  className?: string;
  returnFocus?: () => void;
}

export default function Sheet(props: SheetProps) {
  // 未使用的抽屉无需挂载手势和对话框。首次打开后保留实例供退场和焦点归还。
  const [visited, setVisited] = useState(props.open);
  if (!visited && props.open) setVisited(true);
  return visited || props.open ? <MountedSheet {...props} /> : null;
}

function MountedSheet({ dismissFromFull, hideClose, toggleOnGrip = true, onStepBack, open, onClose, title, headerExtra, children, className, returnFocus, full, onFullChange }: SheetProps) {
  const step = useDialogStep(open);
  useBackLayer(open, onStepBack ?? onClose, !!onStepBack);
  useBackLayer(!!step, () => step?.finish(null));
  if (step) {
    title = step.title;
    headerExtra = undefined;
    onClose = () => step.finish(null);
    className = undefined;
  }
  const [expanded, setExpanded] = useState(false);
  const isFull = open && !step && (full ?? expanded);
  useLayoutEffect(() => {
    if (!open) setExpanded(false);
  }, [open]);
  const motion = useDrawerMotion(!open ? "collapsed" : isFull ? "full" : "open", next => {
    (onFullChange ?? setExpanded)(next === "full");
  }, { dismiss: onClose, dismissFromFull });
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        {/* 遮罩：Radix 内置点击关闭 */}
        <Dialog.Overlay className="lm-sheet-mask" />
        <Dialog.Content
          ref={motion.ref}
          {...motion.gestures}
          data-full={isFull}
          className={cn("lm-sheet", className)}
          onCloseAutoFocus={returnFocus ? (event) => {
            event.preventDefault();
            returnFocus();
          } : undefined}
          aria-label={typeof title === "string" ? undefined : "抽屉面板"}
        >
          <div className="lm-sheet__handle" data-drawer-grip aria-hidden onClick={toggleOnGrip ? motion.toggle : undefined} />
          {(title || headerExtra) && (
            <div className="lm-sheet__header" data-drawer-grip>
              {/* Radix 要求 Title 存在（读屏播报抽屉名称）；无标题时视觉隐藏兜底 */}
              <Dialog.Title className={cn("lm-sheet__title", !title && "lm-sr-only")}>
                {title ?? "抽屉面板"}
              </Dialog.Title>
              <Dialog.Description className="lm-sr-only">
                底部抽屉面板，按 Escape 或点击遮罩可关闭
              </Dialog.Description>
              <div className="lm-row">
                {typeof headerExtra === "function" ? headerExtra(motion.toggle) : headerExtra}
                {(!hideClose || step) && <Dialog.Close asChild>
                  <button
                    type="button"
                    className="lm-icon-btn"
                    aria-label="关闭"
                    style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                  >
                    <IconClose size={17} strokeWidth={2} />
                  </button>
                </Dialog.Close>}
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
          <div className="lm-sheet__body" hidden={!!step}>{children}</div>
          {step && <div className="lm-sheet__body"><ActionBody step={step} /></div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
