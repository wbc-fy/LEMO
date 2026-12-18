"use client";

/**
 * 站外商品卡链接：手机端先唤起对应 App 的商品页；App 没装/没唤起时回落平台网页。
 * 桌面端保持普通新窗口外链（target=_blank）。
 *
 * 为什么需要手写回退：自定义 scheme 在未安装 App 时的表现因浏览器而异（Safari 弹框、
 * Android 静默失败）。这里给 2.5s 窗口：页面仍可见就落到网页商品页，页面被 App 切走
 * （visibilitychange/pagehide）就取消回退。
 */
import { useCallback, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";

function isMobile() {
  return typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

interface Props extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  href: string;
  /** 手机端网页回落地址（桌面 href 不一定适合手机，如 item.jd.com → item.m.jd.com） */
  mobileHref?: string;
  /** 平台 App 商品页 scheme；空 = 不尝试唤起 */
  appHref?: string;
  "data-market"?: string;
  "data-category"?: string;
  "data-via"?: string;
  children: ReactNode;
}

export default function MarketLink({ href, mobileHref, appHref, children, onClick, ...rest }: Props) {
  const fallback = mobileHref || href;
  const handleClick = useCallback((event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || !appHref || !isMobile()) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();

    let left = false;
    let timer = 0;
    const cleanup = () => {
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("pagehide", leave);
      if (timer) window.clearTimeout(timer);
    };
    const leave = () => {
      if (document.visibilityState === "hidden") left = true;
      cleanup();
    };
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", leave);
    timer = window.setTimeout(() => {
      cleanup();
      if (!left && document.visibilityState === "visible") window.location.href = fallback;
    }, 2500);

    try {
      window.location.href = appHref;
    } catch {
      cleanup();
      window.location.href = fallback;
    }
  }, [appHref, fallback, onClick]);

  return (
    <a {...rest} href={href} target="_blank" rel="noopener noreferrer nofollow" onClick={handleClick}>
      {children}
    </a>
  );
}
