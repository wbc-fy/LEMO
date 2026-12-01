"use client";

/**
 * 首页顶栏消息入口（2026-12-01 用户令：私信与通知合并进一个 ✉，红点为两类未读之和）。
 *
 * 语义：原来是两枚图标 —— ✉ 私信（批次12）+ 🔔 通知（批次14）。合并后只剩一枚 ✉，
 *   点开 /messages，页内用「私信 / 通知」两个分类切换。
 *
 * 未读权威道沿用两枚旧徽章的教义（重挂载基线重拉 + realtime 事件防抖 600ms 重拉，
 *   无跨组件共享状态）：这里同时订阅 inbox 与 notifications 两路，计数相加；
 *   进入 /messages 后由两个 Loader 各自置本机基线，回首页重挂载即归零。
 *
 * 未登录 / 非远程后端 → 素信封无徽标（诚实展示，页内自有 LoginPrompt 引导）。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { IconMail } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import { getNewNotifCount, getUnreadCount, subscribeInbox, subscribeNotifications } from "@/lib/api";
import { featureFlags } from "@/lib/config";

export default function MessagesBadge() {
  const { user, isLoggedIn, isRemote } = useAuth();
  const uid = user?.id ?? null;
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!uid || !isLoggedIn || !isRemote) {
      setCount(0);
      return;
    }
    let active = true;
    let unsubInbox: (() => void) | undefined;
    let unsubNotif: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /* 两路取数合成一个计数：任一失败按 0 计，不把整枚徽标打成错误的红点 */
    const pull = () => {
      Promise.all([getUnreadCount(), getNewNotifCount()]).then(([inbox, notif]) => {
        if (active) setCount(Math.max(0, inbox) + Math.max(0, notif));
      });
    };
    pull(); // 挂载基线
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(pull, 600);
    };
    subscribeInbox(schedule).then((fn) => {
      if (active) unsubInbox = fn;
      else fn();
    });
    subscribeNotifications(schedule).then((fn) => {
      if (active) unsubNotif = fn;
      else fn();
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (unsubInbox) unsubInbox();
      if (unsubNotif) unsubNotif();
    };
  }, [uid, isLoggedIn, isRemote]);

  /* flag 判定放 hook 之后（hooks 规则）：false 时入口整体消失 —— 私信关闭但通知还在的
     组合不存在（通知依赖互动，私信是并列入口），沿用批次12 的门控口径 */
  if (!featureFlags.privateMessages) return null;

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
