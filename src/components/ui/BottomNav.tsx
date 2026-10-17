"use client";

/**
 * 底部导航（向小红书看齐：五位布局）
 * - 首页 / 预拼装 / 发布（中央红色圆角 + 按钮）/ 展柜 / 我
 * - 展柜为双核心功能之一：常驻品牌红高亮（--accent），突出核心入口；
 *   消息入口收进顶栏铃铛与「我的」菜单
 * - 60px + 底部安全区自适应
 * - 3D 工作台与发布页自动隐藏（全屏沉浸式）
 * - 选中项：小红书红 + 加粗（不只靠颜色）；图标为统一线性 SVG
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  IconBuild,
  IconCabinet,
  IconHome,
  IconPlus,
  IconUser,
  type IconProps,
} from "@/components/ui/Icons";
import { isFullscreenRoute, navItems } from "@/lib/config";
import { cn } from "@/lib/utils";

/** 导航图标映射：config.navItems.icon（key 名）→ SVG 组件（publish 走特殊渲染） */
const NAV_ICONS: Record<string, (p: IconProps) => React.ReactElement> = {
  home: IconHome,
  build: IconBuild,
  cabinet: IconCabinet,
  me: IconUser,
};

/** 判断某导航项是否处于激活状态（按路由前缀匹配） */
function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function BottomNav() {
  const pathname = usePathname() ?? "/";

  // 全屏路由（3D 工作台 / 发布页）隐藏底部导航
  if (isFullscreenRoute(pathname)) return null;

  return (
    <nav className="lm-bottomnav" aria-label="主导航">
      <div className="lm-bottomnav__inner">
        {navItems.map((item) => {
          const active = isActive(pathname, item.href);

          /* 中央发布按钮：小红书式红色圆角矩形 + 白色加号 */
          if (item.key === "publish") {
            return (
              <Link
                key={item.key}
                href={item.href}
                className="lm-bottomnav__item"
                aria-label="发布笔记"
              >
                <span className="lm-bottomnav__publish" aria-hidden>
                  <IconPlus size={20} strokeWidth={2.6} />
                </span>
              </Link>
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
  );
}
