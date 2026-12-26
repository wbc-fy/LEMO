"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import BrandMark from "@/components/ui/BrandMark";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { IconArrowDown, IconChevronRight } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { installedApp } from "@/lib/appVersion";
import { checkVersion, safeRoute, type InstallRequest } from "./platform";
import dynamic from "next/dynamic";
import { shellCache } from "./storage";
import styles from "./web.module.css";

const InstallPanel = dynamic(() => import("./InstallPanel").catch(() => ({
  default: () => <p role="status">暂时无法加载安装选项，请联网后重新打开乐模。</p>,
})), { loading: () => <p role="status">正在加载…</p> });

const Access = createContext({ visible: false, installed: false, show: () => {} });

export function AppEntry({ footer = false }: { footer?: boolean }) {
  const app = useContext(Access);
  if (!app.visible) return null;
  const label = app.installed ? "应用与缓存" : "安装乐模";
  if (footer) return <button className={styles.footer} onClick={app.show}>{label}</button>;
  return <button className={"lm-list-item " + styles.entry} onClick={app.show}>
    <span className="lm-list-item__icon"><IconArrowDown size={19} /></span>
    <span className="lm-list-item__main">{label}</span>
    <span className="lm-meta">{app.installed ? "检查更新" : "添加到桌面"}</span>
    <IconChevronRight size={15} />
  </button>;
}

function Launch() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? null : <div className={styles.launch} aria-hidden><BrandMark size={76} /></div>;
}

export default function WebApp({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { show } = useToast();
  const [visible, setVisible] = useState(false);
  const [open, setOpen] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [prompt, setPrompt] = useState<InstallRequest>();
  const [update, setUpdate] = useState(false);
  const [later, setLater] = useState(false);
  const [busy, setBusy] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);

  useEffect(() => {
    if (installedApp(navigator.userAgent)) return;
    setVisible(true);
    const standalone = matchMedia("(display-mode: standalone)");
    const detect = () => setInstalled(standalone.matches || !!(navigator as Navigator & { standalone?: boolean }).standalone);
    detect();
    const events = new AbortController();
    const options = { signal: events.signal };
    standalone.addEventListener("change", detect, options);
    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault();
      setPrompt(event as InstallRequest);
    }, options);
    window.addEventListener("appinstalled", () => {
      setPrompt(undefined);
      setInstalled(true);
      show("已安装乐模", "success");
    }, options);

    // 离线时阻止 Next 的软导航把当前正文替换成浏览器错误页。直达地址由工作线程兜底。
    document.addEventListener("click", event => {
      if (navigator.onLine || event.defaultPrevented || event.metaKey || event.ctrlKey ||
          event.shiftKey || event.altKey || event.button !== 0) return;
      const a = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
      if (!a || a.origin !== location.origin || a.target || a.hasAttribute("download") ||
          (a.pathname === location.pathname && a.search === location.search)) return;
      event.preventDefault();
      event.stopPropagation();
      if (a.pathname === "/cabinet") {
        if (!navigator.serviceWorker?.controller || !window.caches) return show("联网打开一次展柜后再试", "info");
        void caches.match("/cabinet", { cacheName: shellCache })
          .then(hit => hit ? location.assign(a.href) : show("请先联网准备展柜", "info"))
          .catch(() => show("暂时无法读取离线展柜", "info"));
      } else show("此页面需要联网，当前内容已保留", "info");
    }, { ...options, capture: true });

    let last = 0;
    const refresh = () => {
      if (process.env.NODE_ENV !== "production" || !navigator.onLine || document.hidden || Date.now() - last < 300000) return;
      last = Date.now();
      void checkVersion().then(newer => { if (newer && !events.signal.aborted) setUpdate(true); }).catch(() => {});
      if (!navigator.serviceWorker || !window.caches) return;
      void navigator.serviceWorker.register("/lemo-push.js", { scope: "/", updateViaCache: "none" })
        .then(reg => {
          if (events.signal.aborted) return;
          if (registration.current) { void reg.update().catch(() => {}); return; }
          registration.current = reg;
          function watch() {
            const worker = reg.installing;
            worker?.addEventListener("statechange", () => {
              if (worker.state === "installed" && reg.active) setUpdate(true);
            }, options);
          }
          if (reg.waiting) setUpdate(true);
          watch();
          reg.addEventListener("updatefound", watch, options);
        }).catch(() => {});
    };
    refresh();
    window.addEventListener("online", refresh, options);
    document.addEventListener("visibilitychange", refresh, options);
    const timer = setInterval(refresh, 300000);
    return () => { clearInterval(timer); events.abort(); registration.current = undefined; };
  }, [show]);

  async function install() {
    if (!prompt) return;
    setPrompt(undefined);
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === "accepted") setInstalled(true);
    } catch { show("请使用浏览器菜单添加到桌面", "info"); }
  }

  async function check() {
    setBusy(true);
    try {
      const newer = await checkVersion();
      await registration.current?.update();
      if (newer || registration.current?.waiting) setUpdate(true);
      else show("网页版已是最新版本", "success");
    } catch { show("暂时无法检查更新，请联网后重试", "error"); }
    finally { setBusy(false); }
  }

  function mayRefresh() {
    if (!navigator.onLine || document.hidden) {
      show("请联网后更新", "info");
      return false;
    }
    const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
    if (!safeRoute(location.pathname) || [...dialogs].some(el => !el.querySelector("[data-lemo-app]"))) {
      show("请先完成当前操作，再从「我」中更新", "info");
      return false;
    }
    try {
      if (!localStorage.getItem("lemo.album.outbox") && !localStorage.getItem("lemo.cabinet.outbox")) return true;
      show("还有待上传的内容，请同步后再更新", "info");
    } catch { show("无法检查本机任务，请稍后重试", "error"); }
    return false;
  }

  function apply() {
    if (!mayRefresh()) return;
    const waiting = registration.current?.waiting;
    if (!waiting) return location.reload();
    setBusy(true);
    const finish = () => {
      waiting.removeEventListener("statechange", changed);
      clearTimeout(timer);
      setBusy(false);
    };
    const changed = () => {
      if (waiting.state !== "activated") return;
      finish();
      if (mayRefresh()) location.reload();
    };
    const timer = setTimeout(() => { finish(); show("更新超时，请稍后重试", "error"); }, 8000);
    waiting.addEventListener("statechange", changed);
    waiting.postMessage("lemo:activate");
  }

  const canApply = safeRoute(path);
  return <Access.Provider value={{ visible, installed, show: () => setOpen(true) }}>
    <Launch />
    {children}
    {visible && update && !later && !open && canApply &&
      <aside className={styles.notice} aria-label="应用更新">
        <strong>乐模有新版本</strong>
        <Button size="sm" variant="secondary" onClick={() => setLater(true)}>稍后</Button>
        <Button size="sm" loading={busy} onClick={apply}>立即更新</Button>
      </aside>}
    <Sheet className={styles.sheet} open={open} onClose={() => setOpen(false)} title={installed ? "应用与缓存" : "安装乐模"}>
      {open && <InstallPanel installed={installed} install={prompt ? install : undefined}
        busy={busy} update={update} apply={apply} check={check} />}
    </Sheet>
  </Access.Provider>;
}
