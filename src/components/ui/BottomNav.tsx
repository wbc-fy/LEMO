"use client";

import { pocketBuild } from "@/lib/pocketBuild";
import { navigateFromLayer } from "./useBackLayer";
import { useExploreHref } from "@/lib/explore";

/**
 * 底部导航（向小红书看齐：五位布局）
 * - 首页 / 探索 / 发布（中央红色圆角 + 按钮）/ 展柜 / 我
 *   （探索默认进入改件，回访时恢复上次频道）
 * - 2026-11-30：中央 + 不再直达 /publish，而是打开「发布 / 上传」抽屉，把
 *   全部创作入口收在一处：发布笔记 / 上传改件（.glb，受 featureFlags 门控）/
 *   添加藏品（跳 /cabinet#add，由 CabinetView 读到 hash 后自动开添加抽屉）。
 * - 展柜为双核心功能之一：常驻品牌红高亮（--accent），突出核心入口；
 *   消息入口收进顶栏铃铛与「我的」菜单
 * - 60px + 底部安全区自适应；3D 工作台与发布页自动隐藏（全屏沉浸式）
 * - 选中项：小红书红 + 加粗（不只靠颜色）；图标为统一线性 SVG
 */
import { useEffect, useState } from "react";
import { isNavSection } from "@/lib/navSection";
import Link, { useLinkStatus } from "next/link";
import { conserveData, preferences, watchPreferences } from "@/lib/experience";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  IconBuild,
  IconCabinet,
  IconChevronRight,
  IconFileText,
  IconHome,
  IconPlus,
  IconUser,
  IconWrench,
  type IconProps,
} from "@/components/ui/Icons";
import { featureFlags, isFullscreenRoute, modGlbConfig, navItems } from "@/lib/config";
import { requestCabinetAdd } from "@/lib/cabinetAddIntent";
import { cn } from "@/lib/utils";

/** 导航图标映射：config.navItems.icon（key 名）→ SVG 组件（publish 走特殊渲染） */
const NAV_ICONS: Record<string, (p: IconProps) => React.ReactElement> = {
  home: IconHome,
  build: IconBuild,
  /* 2026-12-05 用户令：改件沿用原「预拼装」的三维方块图标（不再用扳手） */
  parts: IconBuild,
  cabinet: IconCabinet,
  me: IconUser,
};

/* 创作抽屉按需加载（2026-12-07 首屏性能批）：Sheet 基于 Radix Dialog，只在点「+」
   后才需要。此前它随全局 BottomNav 静态进每个页面的首屏 bundle；改成点开时才 import。 */
const Sheet = dynamic(() => import("@/components/ui/Sheet"), { ssr: false });

/** 中央「+」抽屉里的创作入口（全部上传/发布动作的唯一入口） */
interface UploadOption {
  key: string;
  title: string;
  desc: string;
  href: string;
  icon: (p: IconProps) => React.ReactElement;
}

const UPLOAD_OPTIONS: UploadOption[] = [
  {
    key: "post",
    title: "发布笔记",
    desc: "图文笔记，最多 9 张图片",
    href: "/publish",
    icon: IconFileText,
  },
  ...(featureFlags.modPartsIndex && featureFlags.modPartsUpload
    ? [
        {
          key: "mod",
          title: "上传改件",
          desc: "图文或 3D 作品，支持 " + modGlbConfig.formats.join("、").toUpperCase(),
          href: "/publish/mod-part",
          icon: IconWrench,
        },
      ]
    : []),
  {
    key: "item",
    title: "添加藏品",
    desc: "拍照入库，记录堆积与制作进度",
    href: "/cabinet#add",
    icon: IconCabinet,
  },
];


function NavLabel({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return <span aria-live="polite" className={pending ? "lm-nav-wait" : undefined}>{pending ? "进入中" : label}</span>;
}

export default function BottomNav() {
  const pathname = usePathname() ?? "/";
  const previous = useExploreHref(pathname);
  const exploreHref = pocketBuild ? "/kits" : previous;
  const router = useRouter();
  const [uploadOpen, setUploadOpen] = useState(false);
  /* 首屏先关预取、load 后（或空闲/兜底 3s）再打开（2026-12-07 首屏性能批）：
     Next 的自动 prefetch 会在首屏同时拉 4 条 RSC
     及对应路由 chunk（实测约 100KB JS），与封面图抢带宽。延后到 load/idle 后
     再预取，点击时导航依旧是热的，只是首帧不再为它付账。 */
  const [limited, setLimited] = useState(true);
  useEffect(() => watchPreferences(() => setLimited(conserveData())), []);
  const [prefetchReady, setPrefetchReady] = useState(false);
  useEffect(() => {
    let idleId: number | undefined;
    let scheduled: number | undefined;
    let fired = false;
    const enable = () => {
      if (fired) return;
      fired = true;
      setPrefetchReady(true);
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    const schedule = () => {
      if (typeof ric === "function") idleId = ric(enable, { timeout: 3_000 });
      else scheduled = window.setTimeout(enable, 1_500);
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    /* 慢网兜底：3s 内还没 load 也要让一级入口可预取，别无限期空着 */
    const fallback = window.setTimeout(enable, 3_000);
    return () => {
      window.removeEventListener("load", schedule);
      if (idleId !== undefined) cic?.(idleId);
      if (scheduled) window.clearTimeout(scheduled);
      window.clearTimeout(fallback);
    };
  }, []);

  // 全屏路由（3D 工作台 / 发布页）隐藏底部导航
  if (isFullscreenRoute(pathname)) return null;

  return (
    <>
      <nav className="lm-bottomnav" aria-label="主导航">
        <div className="lm-bottomnav__inner">
          {navItems.filter(item => !pocketBuild || item.key === "parts" || item.key === "cabinet").map((item) => {
            const active = isNavSection(pathname, item.href);

            /* 中央发布按钮：小红书式红色圆角矩形 + 白色加号 → 打开创作入口抽屉 */
            if (item.key === "publish") {
              return (
                <button
                  key={item.key}
                  type="button"
                  className="lm-bottomnav__item"
                  aria-label="发布或上传"
                  aria-haspopup="dialog"
                  aria-expanded={uploadOpen}
                  onClick={() => setUploadOpen(true)}
                >
                  <span className="lm-bottomnav__publish" aria-hidden>
                    <IconPlus size={20} strokeWidth={2.6} />
                  </span>
                </button>
              );
            }

            const Icon = NAV_ICONS[item.icon] ?? IconHome;
            /* 展柜：核心功能常驻高亮（品牌红图标+半粗文字），选中时叠加 active 加粗 */
            const accent = item.key === "cabinet";
            return (
              <Link
                key={item.key}
                href={item.key === "parts" ? exploreHref : item.href}
                /* 探索两频道读取 searchParams，自动模式可能只预取布局。空闲后预取目标页。 */
                prefetch={prefetchReady && !limited ? (item.key === "parts" ? true : undefined) : false}
                onClick={(event) => {
                  if (pathname !== (item.key === "parts" ? exploreHref.split("?")[0] : item.href) || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  window.scrollTo({ top: 0, behavior: preferences().quiet || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
                }}
                className={cn(
                  "lm-bottomnav__item",
                  accent && "lm-bottomnav__item--accent",
                  active && "lm-bottomnav__item--active"
                )}
                aria-current={active ? "page" : undefined}
              >
                <span className="lm-bottomnav__icon" aria-hidden>
                  <Icon size={22} strokeWidth={active ? 2.2 : 1.8} />
                </span>
                <NavLabel label={pocketBuild && item.key === "parts" ? "模型库" : item.label} />
              </Link>
            );
          })}
        </div>
      </nav>

      {/* 创作入口抽屉：把「发笔记 / 传改件 / 入库藏品」三处上传收进一个 +；
          首次点开才挂载/加载（首屏零成本，关闭即卸载） */}
      {uploadOpen ? (
        <Sheet open onClose={() => setUploadOpen(false)} title="发布 / 上传">
          <div className="lm-col" style={{ gap: 8 }}>
            {UPLOAD_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.key}
                  type="button"
                  className="lm-list-item"
                  onClick={() => {
                    setUploadOpen(false);
                    /* 已在目标页（如展柜页内再点「添加藏品」）：同路径 push 只改 hash，
                       App Router 不保证派发 hashchange → 直发同页事件由页面自己开抽屉
                       （评审 P1：旧写法在展柜页点「添加藏品」抽屉不弹）。 */
                    const [path] = opt.href.split("#");
                    if (path === pathname) {
                      if (opt.href.includes("#add")) requestCabinetAdd();
                      return;
                    }
                    navigateFromLayer(opt.href, router);
                  }}
                >
                  <span className="lm-list-item__icon" aria-hidden>
                    <Icon size={19} strokeWidth={1.8} />
                  </span>
                  <span className="lm-list-item__main lm-col" style={{ gap: 1 }}>
                    <b>{opt.title}</b>
                    <span className="lm-meta">{opt.desc}</span>
                  </span>
                  <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
                    <IconChevronRight size={15} strokeWidth={2} />
                  </span>
                </button>
              );
            })}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
