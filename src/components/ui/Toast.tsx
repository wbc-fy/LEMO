"use client";

/**
 * 轻提示 Toast（规范 §04.1 / §04.2）
 * - 成功操作轻提示；失败操作提供"重试"入口
 * - 通过 Context 全局挂载（app/layout.tsx 中的 ToastProvider）
 * - 鲁棒性：useToast 在未包裹 Provider 的极端情况下返回 no-op，
 *   只打印告警，不会让页面崩溃
 */
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { IconCheck, IconClose, IconInfo } from "@/components/ui/Icons";
import { cn } from "@/lib/utils";

type ToastKind = "success" | "error" | "info";

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
  onRetry?: () => void;
}

interface ToastContextValue {
  show: (message: string, kind?: ToastKind, onRetry?: () => void) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/** 同屏最多展示的 Toast 条数（超出丢弃最早的） */
const MAX_VISIBLE = 3;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const remove = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const show = useCallback(
    (message: string, kind: ToastKind = "success", onRetry?: () => void) => {
      if (!message) return; // 空消息防御
      const id = ++idRef.current;
      setToasts((list) => [...list.slice(-(MAX_VISIBLE - 1)), { id, message, kind, onRetry }]);
      // 错误提示停留更久，给用户留出点击"重试"的时间
      const timer = setTimeout(() => remove(id), kind === "error" ? 5000 : 2600);
      timersRef.current.set(id, timer);
    },
    [remove]
  );

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      {/* role=status：读屏器友好，不打断当前操作播报 */}
      <div className="lm-toast-wrap" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={cn("lm-toast", t.kind === "error" && "lm-toast--error")}>
            <span aria-hidden style={{ display: "inline-flex" }}>
              {t.kind === "success" ? <IconCheck size={16} strokeWidth={2.2} /> : t.kind === "error" ? <IconClose size={16} strokeWidth={2.2} /> : <IconInfo size={16} />}
            </span>
            <span>{t.message}</span>
            {t.onRetry && (
              <button
                type="button"
                className="lm-toast__retry"
                onClick={() => {
                  remove(t.id);
                  t.onRetry?.();
                }}
              >
                重试
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** 获取 Toast 调用入口；未挂载 Provider 时安全降级为 console 告警 */
export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  return (
    ctx ?? {
      show: (message) => {
        // eslint-disable-next-line no-console
        console.warn("[LEMO] ToastProvider 未挂载，消息未展示：", message);
      },
    }
  );
}
