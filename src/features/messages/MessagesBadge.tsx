"use client";

/**
 * 首页顶栏消息入口（2026-12-01 用户令：私信与通知合并进一个 ✉，红点为两类未读之和）。
 *
 * 语义：原来是两枚图标 —— ✉ 私信（批次12）+ 🔔 通知（批次14）。合并后只剩一枚 ✉，
 *   点开 /messages，页内用「私信 / 通知」两个分类切换。
 *
 * 未读权威道沿用两枚旧徽章的教义（重挂载基线重拉 + realtime 事件防抖 600ms 重拉，
 *   无跨组件共享状态）：这里同时订阅 inbox 与 notifications 两路，计数相加。
 *   通知只在用户执行「全部已读」后推进服务端游标。
 *
 * 未登录 / 非远程后端 → 素信封无徽标（诚实展示，页内自有 LoginPrompt 引导）。
 */
import { capabilities } from "@/lib/edition/capabilities";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { IconMail } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { featureFlags } from "@/lib/config";

function subscribeSession(notify: () => void) {
  return pb().authStore.onChange(notify);
}

export default function MessagesBadge() {
  const { isRemote } = useAuth();
  const uid = useSyncExternalStore(subscribeSession, sessionUserId, () => null);
  const [badge, setBadge] = useState<{ ownerId: string; count: number } | null>(null);
  const count = badge?.ownerId === uid ? badge.count : 0;

  useEffect(() => {
    if (!uid || !isRemote) {
      setBadge(null);
      return;
    }
    let active = true;
    let unsubInbox: (() => void) | undefined;
    let unsubNotif: (() => void) | undefined;
    // 登录确定后再加载消息订阅。卸载或换号期间不能接管旧订阅。
    let disconnect: (() => void) | undefined;
    void Promise.all([import("@/lib/api/messages"), import("@/lib/api/notifications")]).then(([
      { getUnreadCount, subscribeInbox }, { getNewNotifCount, subscribeNotifications },
    ]) => {
      if (!active || sessionUserId() !== uid) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let request = 0;
      /* 只提交最新一次读取，避免重连后迟到的响应覆盖当前未读。 */
      const pull = () => {
        const version = ++request;
        Promise.all([featureFlags.privateMessages ? getUnreadCount() : 0, getNewNotifCount()]).then(([inbox, notif]) => {
          if (active && version === request && sessionUserId() === uid) {
            setBadge({ ownerId: uid, count: Math.max(0, inbox) + Math.max(0, notif) });
          }
        });
      };
      pull(); // 挂载基线
      const schedule = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(pull, 600);
      };
      let connecting = false;
      const connectInbox = () => {
        if (!featureFlags.privateMessages || unsubInbox || connecting) return;
        connecting = true;
        void subscribeInbox(schedule, { ownerId: uid }).then((stop) => {
          connecting = false;
          if (active) unsubInbox = stop ?? undefined;
          else stop?.();
        });
      };
      const resume = () => { schedule(); connectInbox(); };
      const onVisibility = () => { if (document.visibilityState === "visible") resume(); };
      window.addEventListener("online", resume);
      document.addEventListener("visibilitychange", onVisibility);
      connectInbox();
      subscribeNotifications(schedule).then((fn) => {
        if (active) unsubNotif = fn;
        else fn();
      });
      disconnect = () => {
        window.removeEventListener("online", resume);
        document.removeEventListener("visibilitychange", onVisibility);
        if (timer) clearTimeout(timer);
        if (unsubInbox) unsubInbox();
        if (unsubNotif) unsubNotif();
      };
    }).catch(() => { if (active) setBadge(null); });
    return () => {
      active = false;
      disconnect?.();
    };
  }, [uid, isRemote]);


  return (
    <Link
      href={!capabilities.messageInbox ? "/notifications" : "/messages"}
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
