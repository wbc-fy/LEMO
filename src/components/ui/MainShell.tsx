"use client";

/**
 * 主内容容器：根据路由自动切换普通/全屏模式
 * - 普通页面：底部留出导航高度 + 安全区，避免内容被遮挡；页脚（备案公示）挂在内容末尾
 * - 全屏页面（3D 工作台 / 发布 / 详情 / 私信会话）：不留白，底部导航与页脚同时隐藏（规范 §05.2）
 */
import { usePathname } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";
import { installedApp } from "@/lib/appVersion";
import { isFullscreenRoute } from "@/lib/config";
import { useKeyboardInset } from "@/lib/useKeyboardInset";
import { cn } from "@/lib/utils";
import MobileExperience from "./MobileExperience";
import SiteFooter from "./SiteFooter";
import { useTouchPress } from "./useTouchPress";

export default function MainShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  useEffect(() => {
    // 只用于选择渲染效果，不参与权限或桥接判定。
    if (!installedApp(navigator.userAgent)) return;
    const root = document.documentElement;
    root.setAttribute("data-lemo-android", "");
    return () => root.removeAttribute("data-lemo-android");
  }, []);
  useEffect(() => {
    const resume = () => {
      if (!navigator.onLine || document.hidden) return;
      try {
        if (localStorage.getItem("lemo.album.outbox")) {
          void import("@/features/cabinet/albumQueue").then(m => m.flushAlbums()).catch(() => {});
        }
        if (!localStorage.getItem("lemo.cabinet.outbox")) return;
      } catch { return; }
      void import("@/features/cabinet/offline").then(m => m.flushCabinet()).catch(() => {});
    };
    resume();
    const timer = window.setInterval(resume, 30000);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  useTouchPress();
  useKeyboardInset();
  const fullscreen = isFullscreenRoute(pathname);
  return (
    <>
      <MobileExperience pathname={pathname} />
      <main className={cn("lm-main", fullscreen && "lm-main--fullscreen")}>
        {/* 对话页的路由和脚本都可能晚到，在路由外保留已就绪的页面骨架。 */}
        {pathname === "/agent" ? <Suspense fallback={null}>{children}</Suspense> : children}
        {fullscreen ? null : <SiteFooter />}
      </main>
    </>
  );
}
