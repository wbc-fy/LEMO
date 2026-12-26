"use client";

/**
 * 主内容容器：根据路由自动切换普通/全屏模式
 * - 普通页面：底部留出导航高度 + 安全区，避免内容被遮挡；页脚（备案公示）挂在内容末尾
 * - 全屏页面（3D 工作台 / 发布 / 详情 / 私信会话）：不留白，底部导航与页脚同时隐藏（规范 §05.2）
 */
import { usePathname } from "next/navigation";
import { createContext, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { installedApp } from "@/lib/appVersion";
import { isFullscreenRoute } from "@/lib/config";
import { useKeyboardInset } from "@/lib/useKeyboardInset";
import { cn } from "@/lib/utils";
import Button from "./Button";
import MobileExperience from "./MobileExperience";
import SiteFooter from "./SiteFooter";
import dynamic from "next/dynamic";
import { useTouchPress } from "./useTouchPress";
import { pb, persistedUserId, sessionUserId, isDemoSession, youthRequest, type YouthView } from "@/lib/pocketbase";

// 独立加载网页安装和更新逻辑，保持路由首屏的模块预算。
export const WebApp = dynamic(() => import("@/features/pwa/WebApp"));
const FirstAge = dynamic(() => import("@/features/youth/Youth").then(m => m.FirstAge));
const AgeReminder = dynamic(() => import("@/features/youth/Youth").then(m => m.AgeReminder));
const Protection = dynamic(() => import("@/features/youth/Youth").then(m => m.Protection));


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

  useKeyboardInset();
  const fullscreen = isFullscreenRoute(pathname);
  return (
    <>
      <MobileExperience pathname={pathname} />
      <main className={cn("lm-main", fullscreen && "lm-main--fullscreen")}>
        {/* 详情和标签复核脚本也可能晚于分龄状态返回。让路由独立水合，保留外层骨架。 */}
        {pathname === "/agent" || pathname.startsWith("/kits/") || pathname === "/admin/kit-tags" ? <Suspense fallback={null}>{children}</Suspense> : children}
        {fullscreen ? null : <SiteFooter />}
      </main>
    </>
  );
}

// 弹窗和列表共用外层已核对的账号状态。
export type AgeProps = { id: string; view: YouthView; update: (v: YouthView) => void };
export const AgeContext = createContext<AgeProps | null>(null);

export function YouthBoundary({ children }: { children: ReactNode }) {
  useTouchPress();
  const path = usePathname();
  const [user, setUser] = useState("");
  const [view, setView] = useState<YouthView>();
  const [failed, fail] = useState(false);
  const [round, retry] = useState(0);
  const seq = useRef(0);
  // 提交成功后丢弃此前发出的状态查询，避免旧响应重新显示年龄提示。
  const update = useCallback((next: YouthView) => {
    seq.current++;
    fail(false);
    setView(next);
  }, []);
  useEffect(() => {
    let seen: string | undefined;
    function sync(force = false) {
      const id = isDemoSession() ? "" : sessionUserId() || "";
      if (!force && seen === id) return;
      if (seen !== id) {
        setUser(id);
        setView(undefined);
      }
      seen = id;
      const n = ++seq.current;
      fail(false);
      if (id)
        void new Promise((resolve) => setTimeout(resolve, 0))
          .then(() => youthRequest(id, "status"))
          .then((r) => {
            if (n === seq.current) setView(r);
          })
          .catch(() => {
            if (n === seq.current) fail(true);
          });
    }
    const off = pb().authStore.onChange(() => sync());
    sync();
    function refresh() {
      if (!document.hidden) {
        sync(true);
      }
    }
    document.addEventListener("visibilitychange", refresh);
    function switched(event: StorageEvent) {
      if (event.key === "lemo.pb.auth" && sessionUserId() !== persistedUserId()) window.location.reload();
    }
    window.addEventListener("storage", switched);
    window.addEventListener("online", refresh);
    const tick = setInterval(refresh, 60000);
    return () => {
      seq.current++;
      off();
      window.removeEventListener("storage", switched);
      window.removeEventListener("online", refresh);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [round]);
  const exempt = !user || ["/help", "/me/blocks", "/me/privacy/rights", "/me/privacy/close", "/login"].includes(path);
  if (!exempt && !failed && view?.onboarding) {
    return <FirstAge key={user} id={user} view={view} update={update} />;
  }
  const restricted = view?.band && view.band !== "adult";
  // 离线冷启动无法拉取保护状态，也可能无法加载动态保护模块。保持原来拒绝访问的边界。
  if (!exempt && failed && !navigator.onLine) {
    return <main className="lm-page lm-col">
      <h1 className="lm-section-title">需要联网确认账号保护状态</h1>
      <p>本机保存的内容会保留，恢复网络后将自动重试。</p>
      <Button onClick={() => retry(n => n + 1)}>重新检查</Button>
    </main>;
  }
  if (!exempt && (failed || restricted)) {
    return <Protection key={user} user={user} view={failed ? undefined : view} update={update} retry={() => retry(n => n + 1)} />;
  }
  // 水合后等候账号状态时隐藏并禁止交互，保留已由服务端渲染的路由节点。
  const checking = !exempt && !view;
  // 只在消费年龄信息的页面更新上下文，避免打断其他页面仍在等待脚本的服务端节点。
  const needsAge = path === "/help" || path === "/me/privacy" || path === "/me/privacy/youth";
  return <div inert={checking} style={{display: checking ? "none" : "contents"}}>
    {!exempt && view?.required && !path.startsWith("/me/privacy") && (
      <AgeReminder key={user} id={user} view={view} update={update} />
    )}
    <AgeContext.Provider value={needsAge && user && view ? { id: user, view, update } : null}>
      {children}
    </AgeContext.Provider>
  </div>;
}
