"use client";
import { capabilities } from "@/lib/edition/capabilities";
import { accountDestination, communityPage } from "@lemo/auth/navigation";
import { domesticOrigin } from "@/lib/config";
import { sessionAccess } from "@/lib/edition/access";

/**
 * 主内容容器：根据路由自动切换普通/全屏模式
 * - 普通页面：底部留出导航高度 + 安全区，避免内容被遮挡；页脚（备案公示）挂在内容末尾
 * - 全屏页面（3D 工作台 / 发布 / 详情 / 私信会话）：不留白，底部导航与页脚同时隐藏（规范 §05.2）
 */
import { usePathname } from "next/navigation";
import { createContext, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { forgetCabinetCheck, recordCabinetCheck } from "@/features/youth/cabinetPermit";
import { loadYouth, useCabinetPermit } from "@/features/youth/useCabinetPermit";
import { installedApp } from "@/lib/appVersion";
import { isFullscreenRoute } from "@/lib/config";
import { useKeyboardInset } from "@/lib/useKeyboardInset";
import { cn } from "@/lib/utils";
import Button from "./Button";
import MobileExperience from "./MobileExperience";
import dynamic from "next/dynamic";
import { useTouchPress } from "@lemo/ui/useTouchPress";
import { pb, persistedToken, persistedUserId, sessionUserId, isDemoSession, youthRequest, type YouthView } from "@/lib/pocketbase";

// 安装、更新和离线兜底独立于账号保护边界加载。
export const WebApp = dynamic(() => import("@/features/pwa/WebApp"));
// 页脚保留服务端渲染，全屏页和离线编辑入口无需加载备案链接组件。
const ToolOnlyNotice = dynamic(() => import("@/features/mascot/ToolOnlyNotice"));
const SiteFooter = dynamic(() => import("./SiteFooter"));
const FirstAge = dynamic(() => loadYouth().then(m => m.FirstAge));
const AgeReminder = dynamic(() => loadYouth().then(m => m.AgeReminder));
const Protection = dynamic(() => loadYouth().then(m => m.Protection));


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
  const destination = sessionAccess.externalAccountSettings && accountDestination(pathname);
  const fullscreen = isFullscreenRoute(pathname);
  // 登录等路由的脚本晚到时，只重试路由本身，避免从 main 内部重新水合外层骨架。
  const isolateRoute = pathname === "/login" || pathname === "/agent" ||
    pathname.startsWith("/kits/") || pathname === "/admin/kit-tags";
  return (
    <>
      <MobileExperience pathname={pathname} />
      <main className={cn("lm-main", fullscreen && "lm-main--fullscreen")}>
        {destination ? <div className="lm-page lm-settings">
          <p>{destination === "/community" ? "请使用原来的乐模账号登录并确认访问。" : "账号与隐私设置由原站统一管理。"}</p>
          <a className="lm-btn lm-btn--primary" href={domesticOrigin + destination} referrerPolicy="no-referrer">
            {destination === "/community" ? "使用乐模账号进入" : "前往原站管理"}
          </a>
        </div> : !capabilities.communityPages && communityPage(pathname) ? <ToolOnlyNotice /> :
          isolateRoute ? <Suspense fallback={null}>{children}</Suspense> : children}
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
  const localOwner = failed && path === "/cabinet" ? user : "";
  const OfflineEditor = useCabinetPermit(localOwner);
  // 提交成功后丢弃此前发出的状态查询，避免旧响应重新显示年龄提示。
  const update = useCallback((next: YouthView) => {
    seq.current++;
    fail(false);
    setView(next);
    void recordCabinetCheck(user, pb().authStore.token, next);
  }, [user]);
  useEffect(() => {
    let seen: string | undefined;
    let previousToken = "";
    function sync(force = false) {
      const token = pb().authStore.token;
      const id = isDemoSession() ? "" : sessionUserId() || (!navigator.onLine && persistedUserId()) || "";
      if (!force && seen === id && token === previousToken) return;
      if (seen !== id || token !== previousToken) {
        if (previousToken && previousToken !== token) forgetCabinetCheck();
        previousToken = token;
        setUser(id);
        setView(undefined);
      }
      seen = id;
      const n = ++seq.current;
      if (!id) return fail(false);
      // 断网不查询、不虚构分龄。冷启动仅允许打开本机编辑稿。
      if (!navigator.onLine) {
        fail(true);
        return;
      }
      void new Promise((resolve) => setTimeout(resolve, 0))
        .then(() => youthRequest(id, "status"))
        .then((r) => {
          if (n !== seq.current) return;
          if (token !== persistedToken()) throw Error("登录会话已变化");
          void recordCabinetCheck(id, token, r);
          setView(r);
          fail(false);
        })
        .catch(error => {
          if (n !== seq.current) return;
          if (navigator.onLine || error?.status) forgetCabinetCheck();
          setView(undefined);
          fail(true);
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
      if ((event.key === "lemo.pb.auth" || event.key === null) &&
          (sessionUserId() !== persistedUserId() || (pb().authStore.token || null) !== persistedToken())) window.location.reload();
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
  if (OfflineEditor) return <OfflineEditor key={user} owner={user} />;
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
