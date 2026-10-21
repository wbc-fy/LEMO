/**
 * 根布局（全站骨架）
 * - 挂载设计 Token / 全局样式 / 组件样式
 * - ToastProvider：全局轻提示（规范 §04.2 成功/失败反馈）
 * - MainShell + BottomNav：四个一级入口，工作台路由自动全屏
 */
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import BottomNav from "@/components/ui/BottomNav";
import MainShell from "@/components/ui/MainShell";
import { ToastProvider } from "@/components/ui/Toast";
import BanKickListener from "@/features/auth/BanKickListener";
import { siteConfig } from "@/lib/config";
import "@/styles/globals.css";
import "@/styles/components.css";

export const metadata: Metadata = {
  title: {
    default: `${siteConfig.name} ${siteConfig.en} · ${siteConfig.slogan}`,
    template: `%s · ${siteConfig.name} ${siteConfig.en}`,
  },
  description:
    "乐模 LEMO：以 3D 真实预拼装和个人数字展柜为双核心的模型爱好者社区。买前观察板件与水口，买后管理堆积与完成作品，创作收藏集并与同好交流。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  /* 刘海屏底部安全区适配（底部导航 60px + safe-area） */
  viewportFit: "cover",
  themeColor: "#F7F8FA",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <ToastProvider>
          {/* 封禁实时踢出（批次13 问题2）：全局常驻监听本人 users 行封禁广播，
              命中即 logout+toast+跳登录页；渲染 null 零视觉，离线/未登录 noop */}
          <BanKickListener />
          <MainShell>{children}</MainShell>
          <BottomNav />
        </ToastProvider>
      </body>
    </html>
  );
}
