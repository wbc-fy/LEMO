"use client";

/**
 * 首页顶栏消息入口（2026-12-01 用户令：私信与通知合并进一个 ✉，红点为两类未读之和）。
 *
 * 语义：原来是两枚图标 —— ✉ 私信（批次12）+ 🔔 通知（批次14）。合并后只剩一枚 ✉，
 *   点开 /messages，页内用「私信 / 通知」两个分类切换。
 *
 * 未读权威道沿用两枚旧徽章的教义（重挂载基线重拉 + realtime 事件防抖 600ms 重拉，
 *   无跨组件共享状态）：私信侧走 useUnreadMessages，通知侧订阅 notifications；
 *   计数相加。进入 /messages 后由两个 Loader 各自置本机基线，回首页重挂载即归零。
 *
 * 未登录 / 非远程后端 → 素信封无徽标（诚实展示，页内自有 LoginPrompt 引导）。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { IconMail } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import useUnreadMessages from "@/features/messages/useUnreadMessages";
import { getNewNotifCount, subscribeNotifications } from "@/lib/api";
import { featureFlags } from "@/lib/config";

export default function MessagesBadge() {
  const { user, isLoggedIn, isRemote } = useAuth();
  const uid = user?.id ?? null;
  const [notifCount, setNotifCount] = useState(0);
  const unreadMessages = useUnreadMessages();

  useEffect(() => {
    if (!uid || !isLoggedIn || !isRemote) {
      setNotifCount(0);
      return;
    }
    let active = true;
    let unsub: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pull = () => {
      getNewNotifCount().then((n) => {
        if (active) setNotifCount(Math.max(0, n));
      });
    };
    pull(); // 挂载基线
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
    };
  }, [uid, isLoggedIn, isRemote]);

  /* flag 判定放 hook 之后（hooks 规则）：false 时入口整体消失 —— 私信关闭但通知还在的
     组合不存在（通知依赖互动，私信是并列入口），沿用批次12 的门控口径 */
  if (!featureFlags.privateMessages) return null;

  const count = unreadMessages + notifCount;
  return (
    <Link
      href="/messages"
      className="lm-icon-btn lm-msg-badge-wrap"
      aria-label={count > 0 ? `消息，${count} 条未读` : "消息"}
      style={{ display: "inline-flex", alignItems: "center" }}
    >
      <IconMail size={20} />
      {count > 0 ? (
        <span className="lm-msg-badge" aria-hidden>
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}
