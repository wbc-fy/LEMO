"use client";

/**
 * 私信未读数 hook（顶栏消息入口 + 通知页「私信」入口共用）。
 *
 * 未读数权威道（规格 §3 教义）：重挂载基线重拉 getUnreadCount——进聊天页
 * Badge 随首页卸载 → ChatPane markMessagesRead → 返回首页重挂载精确归零；
 * 无跨组件共享状态。subscribeInbox 事件（新消息/read 置位/hide 全触发）只做
 * 防抖 600ms 重拉 count，吸收 markRead 批量 save 的广播风暴（R9）。
 *
 * flag=false / 未登录 / 非远程 → 恒 0（诚实展示，/messages 页内自有 LoginPrompt 引导）。
 */
import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { getUnreadCount, subscribeInbox } from "@/lib/api";
import { featureFlags } from "@/lib/config";

export default function useUnreadMessages() {
  const { user, isLoggedIn, isRemote } = useAuth();
  const uid = user?.id ?? null;
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!featureFlags.privateMessages || !uid || !isLoggedIn || !isRemote) {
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

  return count;
}
