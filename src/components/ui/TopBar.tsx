"use client";

/**
 * 头部导航 TopBar（规范 §03.2：56px，吸顶轻边框）
 * - showBack：二级页面显示返回按钮
 * - 返回的人类逻辑（2026-11-15 王睿报「从我的进某些页面返回会进首页」）：
 *   **有站内历史一律 router.back()（从哪进来回哪去）**；
 *   backHref 只是无历史（新标签直落）时的兜底落点（如退回稿直落→草稿箱）。
 *   旧实现一律 Link backHref 默认 "/" = 从 /build 进条目页返回也回首页，反人类；
 *   显式 backHref 覆盖历史的中间版也反人类（从 /me 进 stats 返回被送去 /me/parts）。
 * - children：右侧操作区（搜索/通知等，由页面传入）
 */
import BrandMark from "@/components/ui/BrandMark";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { IconChevronLeft } from "@/components/ui/Icons";
import { TopNav, TopNavActions, HeaderSearch } from "@/components/ui/TopNav";
import { siteConfig } from "@/lib/config";
import { cn } from "@/lib/utils";

interface TopBarProps {
  /** 标题（二级页面）；不传时显示品牌 Logo */
  title?: ReactNode;
  showBack?: boolean;
  backLabel?: string;
  /** 无历史（新标签直落）时的兜底返回落点；有历史时一律历史返回 */
  backHref?: string;
  /** 返回导航前可同步保存当前页面的本机状态。 */
  onBeforeBack?: () => void;
  canGoBack?: () => boolean | Promise<boolean>;
  immersive?: boolean;
  hideGlobalSearch?: boolean;
  children?: ReactNode;
  className?: string;
}

export default function TopBar({ title, showBack = false, backLabel = "返回上一页", backHref, onBeforeBack, canGoBack, immersive = false, hideGlobalSearch, children, className }: TopBarProps) {
  const router = useRouter();
  const onBack = async () => {
    if (canGoBack && !(await canGoBack())) return;
    onBeforeBack?.();
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push(backHref ?? "/");
  };
  return (
    <header className={cn("lm-topbar", className)}>
      {/* 三区对称（11-16 王睿令参考 B 站）：左=返回/标识+主导航，中=搜索绝对居中，
          右=页面操作+投稿/头像；桌面 grid 1fr|居中|1fr，移动回落 flex */}
      <div className="lm-topbar__inner">
        <div className="lm-topbar__left">
          {showBack ? (
            <button
              type="button"
              data-lemo-back=""
              onClick={onBack}
              className="lm-icon-btn"
              aria-label={backLabel}
              style={{ display: "inline-flex", alignItems: "center" }}
            >
              <IconChevronLeft size={22} strokeWidth={2} />
            </button>
          ) : null}
          {title ? (
            <div className="lm-topbar__title">{title}</div>
          ) : (
            <Link href="/" className="lm-topbar__logo" aria-label={`${siteConfig.name} ${siteConfig.en} 首页`}>
              <BrandMark size={36} /> <span>{siteConfig.name}</span>
            </Link>
          )}
          {/* 桌面端顶导航（≥960px 显示；移动端由 CSS 隐藏，走底部导航） */}
          {immersive ? null : <TopNav />}
        </div>
        <div className="lm-topbar__center">
          {immersive || hideGlobalSearch ? null : <HeaderSearch />}
        </div>
        <div className="lm-topbar__right">
          {children}
          {/* 桌面端右侧动作区：投稿 + 头像（B 站式） */}
          {immersive ? null : <TopNavActions />}
        </div>
      </div>
    </header>
  );
}
