"use client";

/**
 * 通知页「私信」入口（消息分栏导航里的一项，文字链接 + 未读数字）。
 *
 * 首页顶栏那枚信封是 MessagesBadge（图标 + 私信/通知合计红点）——两处场景不同，
 * 徽标数字语义也不同：这里是「私信未读」，顶栏是「私信 + 通知未读之和」。
 * 共用同一个 useUnreadMessages 单一数据源，避免两套重拉逻辑。
 */
import Link from "next/link";
import useUnreadMessages from "@/features/messages/useUnreadMessages";

export default function MessageEntry({ current }: { current: boolean }) {
  const count = useUnreadMessages();

  return (
    <Link href="/messages" aria-current={current ? "page" : undefined}>
      私信
      {count > 0 ? (
        <span className="lm-v3-message-nav__count" aria-hidden>
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}
