"use client";

/**
 * 底部抽屉 Sheet（规范 §04.1 / §04.2）
 * - 顶部圆角 24px，可关闭、支持滚动
 * - 全局约束：模态窗口禁止多层嵌套 —— 同一时刻只允许一个 Sheet，
 *   由页面层保证；Escape 键与点击遮罩均可关闭
 * - 打开时锁定 body 滚动，关闭后恢复（含清理，防止状态残留）
 */
import { useEffect, type ReactNode } from "react";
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
}

export default function Sheet({ open, onClose, title, headerExtra, children, className }: SheetProps) {
  /* 打开期间锁定背景滚动；组件卸载/关闭时务必恢复 */
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  // 未打开时不渲染任何节点（轻量：普通页面不加载多余 DOM）
  if (!open) return null;

  return (
    <>
      {/* 遮罩：点击关闭 */}
      <div className="lm-sheet-mask" onClick={onClose} aria-hidden />
      <div
        className={cn("lm-sheet", className)}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : "抽屉面板"}
      >
        <div className="lm-sheet__handle" aria-hidden />
        {(title || headerExtra) && (
          <div className="lm-sheet__header">
            <div className="lm-sheet__title">{title}</div>
            <div className="lm-row">
              {headerExtra}
              <button
                type="button"
                className="lm-icon-btn"
                onClick={onClose}
                aria-label="关闭"
                style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}
              >
                <IconClose size={17} strokeWidth={2} />
              </button>
            </div>
          </div>
        )}
        <div className="lm-sheet__body">{children}</div>
      </div>
    </>
  );
}
