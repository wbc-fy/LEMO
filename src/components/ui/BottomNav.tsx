"use client";

/**
 * 底部导航（向小红书看齐：五位布局）
 * - 首页 / 预拼装 / 发布（中央红色圆角 + 按钮）/ 展柜 / 我
 * - 2026-11-30：中央 + 不再直达 /publish，而是打开「发布 / 上传」抽屉，把
 *   全部创作入口收在一处：发布笔记 / 上传改件（.glb，受 featureFlags 门控）/
 *   添加藏品（跳 /cabinet#add，由 CabinetView 读到 hash 后自动开添加抽屉）。
 * - 展柜为双核心功能之一：常驻品牌红高亮（--accent），突出核心入口；
 *   消息入口收进顶栏铃铛与「我的」菜单
 * - 60px + 底部安全区自适应；3D 工作台与发布页自动隐藏（全屏沉浸式）
 * - 选中项：小红书红 + 加粗（不只靠颜色）；图标为统一线性 SVG
 */
import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Sheet from "@/components/ui/Sheet";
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
import { featureFlags, isFullscreenRoute, navItems } from "@/lib/config";
import { requestCabinetAdd } from "@/lib/cabinetAddIntent";
import { cn } from "@/lib/utils";

/** 导航图标映射：config.navItems.icon（key 名）→ SVG 组件（publish 走特殊渲染） */
const NAV_ICONS: Record<string, (p: IconProps) => React.ReactElement> = {
  home: IconHome,
  build: IconBuild,
  cabinet: IconCabinet,
  me: IconUser,
};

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
          desc: "3D 改件 .glb，在线预览与授权",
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

/** 判断某导航项是否处于激活状态（按路由前缀匹配） */
function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function BottomNav() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const [uploadOpen, setUploadOpen] = useState(false);

  // 全屏路由（3D 工作台 / 发布页）隐藏底部导航
  if (isFullscreenRoute(pathname)) return null;

  return (
    <>
      <nav className="lm-bottomnav" aria-label="主导航">
        <div className="lm-bottomnav__inner">
          {navItems.map((item) => {
            const active = isActive(pathname, item.href);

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
                href={item.href}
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
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* 创作入口抽屉：把「发笔记 / 传改件 / 入库藏品」三处上传收进一个 + */}
      <Sheet open={uploadOpen} onClose={() => setUploadOpen(false)} title="发布 / 上传">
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
                  router.push(opt.href);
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
          <p className="lm-meta" style={{ textAlign: "center", margin: "4px 0 0" }}>
            笔记与藏品支持多图上传；改件为 .glb 模型文件
          </p>
        </div>
      </Sheet>
    </>
  );
}
