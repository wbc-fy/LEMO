/**
 * 根布局（全站骨架）
 * - 挂载设计 Token / 全局样式 / 组件样式
 * - ToastProvider：全局轻提示（规范 §04.2 成功/失败反馈）
 * - MainShell + BottomNav：四个一级入口，工作台路由自动全屏
 */
import type { Metadata, Viewport } from "next";
import { Suspense, type ReactNode } from "react";
import { preconnect } from "react-dom";
import { sharedAccount } from "@/lib/api/core/site-routing";
import BottomNav from "@/components/ui/BottomNav";
import MainShell, { WebApp, YouthBoundary } from "@/components/ui/MainShell";
import ActionDialogHost from "@/components/ui/ActionDialogHost";
import { ToastProvider } from "@/components/ui/Toast";
import BanKickListener from "@/features/auth/BanKickListener";
import MascotLoader from "@/features/mascot/MascotLoader";
import dynamic from "next/dynamic";
import { apiConfig, internationalEdition, siteConfig } from "@/lib/config";
import "@/styles/globals.css";
import "@/styles/components.css";

const InternationalSite = dynamic(() => import("@/features/edition/InternationalSite"));

export const metadata: Metadata = {
  title: {
    default: `${siteConfig.name} ${siteConfig.en} · ${siteConfig.slogan}`,
    template: `%s · ${siteConfig.name} ${siteConfig.en}`,
  },
  appleWebApp: { capable: true, title: "乐模", statusBarStyle: "default" },
  other: { "lemo-build": process.env.NEXT_PUBLIC_LEMO_WEB_BUILD || "" },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/brand/lemo-m15.svg", type: "image/svg+xml", sizes: "any" },
    ],
    apple: "/apple-touch-icon.png",
  },
  description:
    "乐模 LEMO 模型爱好者社区。查找模型档案和适配改件，体验 3D 预拼装，用数字展柜记录收藏和制作进度，与同好分享作品。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  /* 刘海屏底部安全区适配（底部导航 60px + safe-area） */
  viewportFit: "cover",
  /* Chrome/Android：键盘弹起时缩小布局视口，`bottom: 0` 的吸底栏自动让位；
     iOS Safari 忽略此值，由 useKeyboardInset 写 --lemo-keyboard-inset 兜底。 */
  interactiveWidget: "resizes-content",
  themeColor: "#f5f5f5",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  /* 图片/接口都在 PocketBase 域：提前建连，弱网下省一次 DNS+TLS 握手 */
  if (sharedAccount) {
    preconnect(apiConfig.pbUrl, { crossOrigin: "anonymous" });
    const tools = process.env.NEXT_PUBLIC_LEMO_TOOL_PB_URL;
    if (tools) preconnect(tools, { crossOrigin: "anonymous" });
  } else preconnect(apiConfig.pbUrl);
  const assetsBase = process.env.NEXT_PUBLIC_ASSETS_BASE?.trim();
  if (assetsBase) preconnect(assetsBase);

  const app = (
        <ToastProvider>
          <ActionDialogHost />
          {/* 安装状态变化不应触发尚在等待页面脚本的路由重新渲染。 */}
          <Suspense fallback={null}><WebApp /></Suspense>
          <BanKickListener />
          <YouthBoundary>
            <MainShell>{children}</MainShell>
            <BottomNav />
            <MascotLoader />
          </YouthBoundary>
        </ToastProvider>
  );
  return (
    <html lang="zh-CN">
      <body>
        {internationalEdition ? <InternationalSite>{app}</InternationalSite> : app}
      </body>
    </html>
  );
}
