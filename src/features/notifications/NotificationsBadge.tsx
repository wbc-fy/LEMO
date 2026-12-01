"use client";

/**
 * 首页顶栏消息铃铛 + 未读徽标岛（批次14，可摘除模块——入口调整只动本文件 +
 * app/page.tsx 一行）。
 *
 * 未读语义与权威道照隔壁私信 MessagesBadge 的先例：重挂载基线重拉
 * getNewNotifCount + realtime 事件防抖 600ms 重拉；进消息页时由
 * NotificationsLoader 置本机基线，回首页重挂载即归零。无跨组件共享状态、
 * 无服务端写入（"已读"存在 localStorage，见 api/notifications.ts 基线段注释）。
 *
 * 徽标类复用私信那两枚（.lm-msg-badge-wrap / .lm-msg-badge）：同款右上外挂数字
 * 胶囊，不新增第三种徽标范式。
 * 未登录/非远程后端 → 素铃铛无徽标（诚实展示，与私信信封同规则）。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { IconBell } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import { useUnreadMessages } from "@/features/messages/MessagesBadge";
import { getNewNotifCount, subscribeNotifications } from "@/lib/api";

export default function NotificationsBadge() {
  const { user, isLoggedIn, isRemote } = useAuth();
  const uid = user?.id ?? null;
  const [count, setCount] = useState(0);
  const unreadMessages = useUnreadMessages();

  useEffect(() => {
    if (!uid || !isLoggedIn || !isRemote) {
      setCount(0);
      return;
    }
    let active = true;
    let unsub: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pull = () => {
      getNewNotifCount().then((n) => {
        if (active) setCount(n);
      });
    };
    pull(); // 挂载基线
    window.addEventListener("lemo:notifications-read", pull);
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(pull, 600);
    };
    subscribeNotifications(schedule).then((fn) => {
      if (active) unsub = fn;
      else fn();
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (unsub) unsub();
      window.removeEventListener("lemo:notifications-read", pull);
    };
  }, [uid, isLoggedIn, isRemote]);

  const total = count + unreadMessages;
  return (
    <Link
      href="/notifications"
      className="lm-icon-btn lm-msg-badge-wrap"
      aria-label={total > 0 ? `消息，${total} 条未读` : "消息"}
    >
      <IconBell size={20} />
      {total > 0 ? (
        <span className="lm-msg-badge" aria-hidden>
          {total > 99 ? "99+" : total}
        </span>
      ) : null}
    </Link>
  );
}
