"use client";

import { useExploreHref } from "@/lib/explore";

/**
 * 桌面端顶部导航（≥960px 显示，向哔哩哔哩 web 看齐）
 * - TopNav：左侧主导航（首页 / 探索 / 展柜）+ B 站式搜索框
 *   （灰底圆角盒 + 右置搜索按钮；提交跳转 /?q=，首页 HomeTabs 读取后过滤）
 * - TopNavActions：右侧动作区（投稿红按钮 + 圆形头像 → 我的）
 * - 展柜为双核心之一：常驻品牌红高亮（--accent），与底导航 accent 呼应
 * - 移动端两套组件整体由 CSS 隐藏，走小红书式底部导航
 */
import { isNavSection } from "@/lib/navSection";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import Cover from "@/components/ui/Cover";
import { IconPlus, IconSearch, IconUser } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import { navItems } from "@/lib/config";
import { cn } from "@/lib/utils";


/** B 站式搜索框：回车 / 点击按钮提交，跳首页并按关键词过滤。
 *  11-16 起独立导出挂顶栏中栏（绝对居中），不再跟随左导航流式排布。 */
export function HeaderSearch() {
  const router = useRouter();
  const [value, setValue] = useState("");
  return (
    <form
      className="lm-topnav__search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const q = value.trim();
        router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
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

/** 左侧主导航文字链（「我」由右侧头像承担，同 B 站；搜索框独立挂中栏） */
export function TopNav() {
  const pathname = usePathname() ?? "/";
  const exploreHref = useExploreHref(pathname);

  return (
    <nav className="lm-topnav" aria-label="主导航（桌面）">
      {navItems
        .filter((item) => item.key !== "publish" && item.key !== "me")
        .map((item) => {
          const active = isNavSection(pathname, item.href);
          /* 展柜：核心功能常驻高亮，选中时叠加 active 加粗 */
          const accent = item.key === "cabinet";
          return (
            <Link
              key={item.key}
              href={item.key === "parts" ? exploreHref : item.href}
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
    </nav>
  );
}

/**
 * 右侧动作区：投稿 + 头像（B 站式圆头像入口）
 * 登录态三态（useAuth）：
 *  - 已登录：圆头像走 Cover 组件（批次10：真图 url 优先、渐变+emoji 兜底，
 *    与全站头像渲染同源），点击进 /me；
 *  - 远程登出：红色「登录」pill → /login（明确 CTA）；
 *  - mock/加载中：默认 IconUser → /me（离线演示，me 页回落 u1）。
 * 首屏（未 ready）与 SSR 均落到默认图标分支，客户端 useEffect 后再切换，无水合不一致。
 */
export function TopNavActions() {
  const current = isNavSection(usePathname() ?? "/", "/me") ? "page" : undefined;
  const { user, isLoggedIn, loggedOut } = useAuth();
  return (
    <div className="lm-topnav-actions">
      <Link href="/publish" className="lm-topnav__publish">
        <IconPlus size={15} strokeWidth={2.6} />
        投稿
      </Link>
      {isLoggedIn && user ? (
        <Link href="/me" className="lm-topnav__avatar" aria-label="我的" aria-current={current} style={{ overflow: "hidden" }}>
          <Cover cover={user.avatar} height={34} artSize={16} />
        </Link>
      ) : loggedOut ? (
        <Link href="/login" className="lm-topnav__publish" aria-label="登录">
          <IconUser size={15} strokeWidth={2.2} />
          登录
        </Link>
      ) : (
        <Link href="/me" className="lm-topnav__avatar" aria-label="我的" aria-current={current}>
          <IconUser size={18} strokeWidth={1.8} />
        </Link>
      )}
    </div>
  );
}

export default TopNav;
