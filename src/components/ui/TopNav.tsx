"use client";

/**
 * 桌面顶部主导航、全站搜索与账户入口。
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import Cover from "@/components/ui/Cover";
import { IconSearch, IconUser } from "@/components/ui/Icons";
import CreateMenu from "./CreateMenu";
import { useAuth } from "@/features/auth/useAuth";
import { featureFlags, isNavActive, navItems } from "@/lib/config";
import { cn } from "@/lib/utils";

/** 从顶栏进入全站搜索，关键词写入地址。 */
export function HeaderSearch() {
  const router = useRouter();
  const [value, setValue] = useState("");
  return (
    <form
      className="lm-topnav__search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const query = value.trim();
        router.push(query ? `/search?q=${encodeURIComponent(query)}` : "/search");
      }}
    >
      <input
        className="lm-topnav__search-input"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={80}
        placeholder="搜索作品、模型、笔记、玩家"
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

  return (
    <nav className="lm-topnav" aria-label="主导航（桌面）">
      {navItems
        .filter((item) => item.key !== "publish" && (item.key !== "parts" || featureFlags.modPartsIndex))
        .map((item) => {
          const active = isNavActive(pathname, item.href);
          return (
            <Link
              key={item.key}
              href={item.href}
              className={cn(
                "lm-topnav__item",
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
  const { user, isLoggedIn, loggedOut } = useAuth();
  return (
    <div className="lm-topnav-actions">
      <CreateMenu />
      {isLoggedIn && user ? (
        <Link href="/me" className="lm-topnav__avatar" aria-label="我的" style={{ overflow: "hidden" }}>
          <Cover cover={user.avatar} height={34} artSize={16} />
        </Link>
      ) : loggedOut ? (
        <Link href="/login" className="lm-topnav__publish lm-topnav__login" aria-label="登录">
          <IconUser size={15} strokeWidth={2.2} />
          登录
        </Link>
      ) : (
        <Link href="/me" className="lm-topnav__avatar" aria-label="我的">
          <IconUser size={18} strokeWidth={1.8} />
        </Link>
      )}
    </div>
  );
}

export default TopNav;
