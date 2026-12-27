"use client";

/**
 * 轻提示 Toast（规范 §04.1 / §04.2）—— M3：Radix Toast 实现
 * - 外部 API 不变：useToast().show(message, kind?, onRetry?)，Provider 仍挂 app/layout.tsx
 * - Radix 提供：Viewport 活区播报（role=status/aria-live 自动接线）、滑动手势关闭、
 *   悬停/聚焦暂停计时（首版手写定时器移除，时长交给 Radix duration）；
 *   错误提示停留更久（5s），给用户留出点"重试"的时间 —— 保持首版策略
 * - 鲁棒性不变：useToast 在未包裹 Provider 时返回 no-op，只打印告警不崩溃
 */
import * as RadixToast from "@radix-ui/react-toast";
import {
  createContext,
  useEffect,
  useCallback,
  useContext,
  useMemo,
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

  const remove = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((message: string, kind: ToastKind = "success", onRetry?: () => void) => {
    if (!message) return; // 空消息防御
    const id = ++idRef.current;
    setToasts((list) => [...list.slice(-(MAX_VISIBLE - 1)), { id, message, kind, onRetry }]);
  }, []);

  useEffect(()=>{
    const update=(e:Event)=>show((e as CustomEvent<string>).detail,"info");
    window.addEventListener("lemo-photo",update);
    return ()=>window.removeEventListener("lemo-photo",update);
  },[show]);

  // 提示进出只更新提示层，避免重绘模型卡片和重启消费方的计时器。
  const actions = useMemo(() => ({ show }), [show]);
  return (
    <RadixToast.Provider swipeDirection="down">
      <ToastContext.Provider value={actions}>{children}</ToastContext.Provider>
      {/* Viewport 自带活区语义；lm-toast-wrap 负责定位在底部导航上方 */}
      <RadixToast.Viewport className="lm-toast-wrap">
        {toasts.map((t) => (
          <RadixToast.Root
            key={t.id}
            className={cn("lm-toast", t.kind === "error" && "lm-toast--error")}
            duration={t.kind === "error" ? 5000 : 2600}
            onOpenChange={(open) => { if (!open) remove(t.id); }}
          >
            <RadixToast.Title asChild>
              <span className="lm-toast__line">
                <span aria-hidden style={{ display: "inline-flex" }}>
                  {t.kind === "success" ? (
                    <IconCheck size={16} strokeWidth={2.2} />
                  ) : t.kind === "error" ? (
                    <IconClose size={16} strokeWidth={2.2} />
                  ) : (
                    <IconInfo size={16} />
                  )}
                </span>
                <span>{t.message}</span>
              </span>
            </RadixToast.Title>
            {t.onRetry && (
              <RadixToast.Action asChild altText="重试上一次失败的操作">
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
              </RadixToast.Action>
            )}
          </RadixToast.Root>
        ))}
      </RadixToast.Viewport>
    </RadixToast.Provider>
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
