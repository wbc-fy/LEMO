/**
 * 头部导航 TopBar（规范 §03.2：56px，吸顶轻边框）
 * - showBack：二级页面显示返回按钮
 * - children：右侧操作区（搜索/通知等，由页面传入）
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { IconChevronLeft } from "@/components/ui/Icons";
import { TopNav, TopNavActions } from "@/components/ui/TopNav";
import { siteConfig } from "@/lib/config";
import { cn } from "@/lib/utils";

interface TopBarProps {
  /** 标题（二级页面）；不传时显示品牌 Logo */
  title?: ReactNode;
  showBack?: boolean;
  /** 返回目标地址；默认回首页 */
  backHref?: string;
  children?: ReactNode;
  className?: string;
}

export default function TopBar({ title, showBack = false, backHref = "/", children, className }: TopBarProps) {
  return (
    <header className={cn("lm-topbar", className)}>
      <div className="lm-topbar__inner">
        {showBack ? (
          <Link
            href={backHref}
            className="lm-icon-btn"
            aria-label="返回上一页"
            style={{ display: "inline-flex", alignItems: "center" }}
          >
            <IconChevronLeft size={22} strokeWidth={2} />
          </Link>
        ) : null}
        {title ? (
          <div className="lm-topbar__title">{title}</div>
        ) : (
          <Link href="/" className="lm-topbar__logo" aria-label={`${siteConfig.name} ${siteConfig.en} 首页`}>
            {siteConfig.en} <span style={{ fontSize: 13, color: "var(--lemo-text-secondary)", fontWeight: 500 }}>{siteConfig.name}</span>
          </Link>
        )}
        {/* 桌面端顶导航（≥960px 显示；移动端由 CSS 隐藏，走底部导航） */}
        <TopNav />
        <div className="lm-topbar__spacer" />
        {children}
        {/* 桌面端右侧动作区：投稿 + 头像（B 站式） */}
        <TopNavActions />
      </div>
    </header>
  );
}
