"use client";

/**
 * 主内容容器：根据路由自动切换普通/全屏模式
 * - 普通页面：底部留出导航高度 + 安全区，避免内容被遮挡
 * - 全屏页面（3D 工作台）：不留白，底部导航同时隐藏（规范 §05.2）
 */
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isFullscreenRoute } from "@/lib/config";
import { useKeyboardInset } from "@/lib/useKeyboardInset";
import { cn } from "@/lib/utils";
import { useTouchPress } from "./useTouchPress";

export default function MainShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  useTouchPress();
  useKeyboardInset();
  return (
    <main className={cn("lm-main", isFullscreenRoute(pathname) && "lm-main--fullscreen")}>
      {children}
    </main>
  );
}
