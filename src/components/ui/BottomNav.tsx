"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import CreateMenu from "./CreateMenu";
import { IconBuild, IconCabinet, IconHome, IconUser, IconWrench, type IconProps } from "./Icons";
import { featureFlags, isFullscreenRoute, isNavActive, navItems } from "@/lib/config";
import { cn } from "@/lib/utils";

const navIcons: Record<string, (props: IconProps) => React.ReactElement> = {
  home: IconHome,
  tools: IconBuild,
  parts: IconWrench,
  cabinet: IconCabinet,
  me: IconUser,
};

export default function BottomNav() {
  const pathname = usePathname() ?? "/";
  if (isFullscreenRoute(pathname)) return null;

  return (
    <nav className="lm-bottomnav" aria-label="主导航">
      <div className="lm-bottomnav__inner">
        {navItems.map((entry) => {
          if (entry.key === "publish") return <CreateMenu key={entry.key} mobile />;
          const item = entry.key === "parts" && !featureFlags.modPartsIndex
            ? { key: "me", label: "我", href: "/me", icon: "me" }
            : entry;
          const active = isNavActive(pathname, item.href);
          const Icon = navIcons[item.icon];
          return (
            <Link key={item.key} href={item.href}
              className={cn("lm-bottomnav__item", active && "lm-bottomnav__item--active")}
              aria-current={active ? "page" : undefined}>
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
