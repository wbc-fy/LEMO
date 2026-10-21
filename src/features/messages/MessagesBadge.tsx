"use client";

/**
 * 首页顶栏私信红点岛（批次12，Q4 可摘除模块——入口调整只动本文件+app/page.tsx 一行）。
 * 信封 Link → /messages + 未读徽标（99+ 截断）。
 *
 * 未读数权威道（规格 §3 教义）：重挂载基线重拉 getUnreadCount——进聊天页
 * Badge 随首页卸载 → ChatPane markMessagesRead → 返回首页重挂载精确归零；
 * 无跨组件共享状态。subscribeInbox 事件（新消息/read 置位/hide 全触发）只做
 * 防抖 600ms 重拉 count，吸收 markRead 批量 save 的广播风暴（R9）。
 *
 * flag=false → null（入口整体消失）；未登录/非远程 → 素信封无徽标（诚实展示，
 * /messages 页内自有 LoginPrompt 引导）。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { IconMail } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import { getUnreadCount, subscribeInbox } from "@/lib/api";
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
    let unsub: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pull = () => {
      getUnreadCount().then((n) => {
        if (active) setCount(n);
      });
    };
    pull(); // 挂载基线
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(pull, 600);
    };
    subscribeInbox(schedule).then((fn) => {
      if (active) unsub = fn;
      else fn();
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (unsub) unsub();
    };
  }, [uid, isLoggedIn, isRemote]);

  /* flag 判定放 hook 之后（hooks 规则：不允许条件调用）——false 时 hook 已跑但
   * uid 通常为空、订阅门控 noop，成本为零 */
  if (!featureFlags.privateMessages) return null;

  return (
    <Link
      href="/messages"
      className="lm-icon-btn lm-msg-badge-wrap"
      aria-label={count > 0 ? `私信，${count} 条未读` : "私信"}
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
