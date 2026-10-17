"use client";

/**
 * 桌面端顶部导航（≥960px 显示，向哔哩哔哩 web 看齐）
 * - TopNav：左侧主导航（首页 / 预拼装 / 展柜）+ B 站式搜索框
 *   （灰底圆角盒 + 右置搜索按钮；提交跳转 /?q=，首页 HomeTabs 读取后过滤）
 * - TopNavActions：右侧动作区（投稿红按钮 + 圆形头像 → 我的）
 * - 展柜为双核心之一：常驻品牌红高亮（--accent），与底导航 accent 呼应
 * - 移动端两套组件整体由 CSS 隐藏，走小红书式底部导航
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { IconPlus, IconSearch, IconUser } from "@/components/ui/Icons";
import { navItems } from "@/lib/config";
import { cn } from "@/lib/utils";

/** 判断某导航项是否处于激活状态（按路由前缀匹配） */
function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** B 站式搜索框：回车 / 点击按钮提交，跳首页并按关键词过滤 */
function HeaderSearch() {
  const router = useRouter();
  const [value, setValue] = useState("");
  return (
    <form
      className="lm-topnav__search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        router.push(`/?q=${encodeURIComponent(value.trim())}`);
      }}
    >
      <input
        className="lm-topnav__search-input"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="搜索模型、笔记、玩家"
        aria-label="搜索"
      />
      <button type="submit" className="lm-topnav__search-btn" aria-label="搜索">
        <IconSearch size={16} strokeWidth={2} />
      </button>
    </form>
  );
}

/** 左侧主导航 + 搜索框（「我」由右侧头像承担，同 B 站） */
export function TopNav() {
  const pathname = usePathname() ?? "/";

  return (
    <nav className="lm-topnav" aria-label="主导航（桌面）">
      {navItems
        .filter((item) => item.key !== "publish" && item.key !== "me")
        .map((item) => {
          const active = isActive(pathname, item.href);
          /* 展柜：核心功能常驻高亮，选中时叠加 active 加粗 */
          const accent = item.key === "cabinet";
          return (
            <Link
              key={item.key}
              href={item.href}
              className={cn(
                "lm-topnav__item",
                accent && "lm-topnav__item--accent",
                active && "lm-topnav__item--active"
              )}
              aria-current={active ? "page" : undefined}
            >
              {item.label}
            </Link>
          );
        })}
      <HeaderSearch />
    </nav>
  );
}

/** 右侧动作区：投稿 + 头像（B 站式圆头像入口） */
export function TopNavActions() {
  return (
    <div className="lm-topnav-actions">
      <Link href="/publish" className="lm-topnav__publish">
        <IconPlus size={15} strokeWidth={2.6} />
        投稿
      </Link>
      <Link href="/me" className="lm-topnav__avatar" aria-label="我的">
        <IconUser size={18} strokeWidth={1.8} />
      </Link>
    </div>
  );
}

export default TopNav;
