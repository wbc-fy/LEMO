"use client";

/**
 * 会话列表加载器（批次12）—— /messages 页客户端取数与 realtime
 * （NotificationsLoader 全套先例：uid 字符串依赖 + active 旗标 + unsub .then 竞态守卫）。
 *
 * 零 mock 教义（messages.ts 首例）：非远程/未登录 → LoginPrompt/诚实空态，
 * 绝不显示假会话——mock 对话会伪造"有人给我发过私信"的隐私错觉。
 *
 * realtime 策略（规格 §3 宽订阅窄判断）：subscribeInbox filter=recipientId 单
 * 不可变字段 → 任何事件防抖 600ms 重拉第一页**整体替换**（页码复位——聚合页
 * 200 行/页，真实会话量级几乎恒一页；续页状态被新事件冲掉是刻意行为，
 * 「加载更多」可再拉）。read 置位/hide 置位事件同样触发重拉 = 吸收
 * markMessagesRead 批量 save 的广播风暴（R9），列表未读徽标恒与服务端一致。
 */
import { useCallback, useEffect, useState } from "react";
import { ErrorBox, EmptyState, SkeletonRows } from "@/components/ui/States";
import Button from "@/components/ui/Button";
import { IconMail } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getConversations, mergeConversationPages, subscribeInbox } from "@/lib/api";
import type { ConversationCard } from "@/lib/types";
import ConversationList from "./ConversationList";

export default function MessagesLoader() {
  const { user, loggedOut, ready, isRemote } = useAuth();
  const uid = user?.id ?? null;
  const [items, setItems] = useState<ConversationCard[] | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  /* 首拉：身份就绪/变化/手动重试触发；登出即清空（不留上个账号的会话残影） */
  useEffect(() => {
    if (!uid) {
      setItems(null);
      return;
    }
    let alive = true;
    setError("");
    setItems(null);
    setPage(1);
    getConversations({ page: 1 })
      .then((res) => {
        if (!alive) return;
        setItems(res.items);
        setHasMore(res.hasMore);
      })
      .catch(() => {
        // getConversations 内部已 catch 返回空 items，此处仅双保险
        if (alive) setError("会话列表加载失败");
      });
    return () => {
      alive = false;
    };
  }, [uid, reloadTick]);

  /* realtime：收件箱任何事件（新消息/read 置位/hide）→ 防抖重拉第一页替换 */
  useEffect(() => {
    if (!uid || !isRemote) return;
    let active = true;
    let unsub: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleReload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        getConversations({ page: 1 })
          .then((res) => {
            if (!active) return;
            setItems(res.items);
            setPage(1);
            setHasMore(res.hasMore);
          })
          .catch(() => {}); // 重拉失败保留现有列表（比清空诚实）
      }, 600);
    };
    subscribeInbox(scheduleReload).then((fn) => {
      if (active) unsub = fn;
      else fn();
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (unsub) unsub();
    };
  }, [uid, isRemote]);

  /* 续页：mergeConversationPages 纯函数（同 peerId 只累加 unread，last 终值在
   * 更早页已定）；流序变化由 realtime 重拉兜底 */
  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const next = await getConversations({ page: page + 1 });
      setItems((prev) => mergeConversationPages(prev ?? [], next.items));
      setPage(next.page);
      setHasMore(next.hasMore);
    } finally {
      setLoadingMore(false);
    }
  }, [page]);

  if (loggedOut) return <LoginPrompt title="登录后查看私信" />;
  if (!ready || !items) {
    return error ? (
      <ErrorBox desc={error} onRetry={() => setReloadTick((t) => t + 1)} />
    ) : (
      <SkeletonRows count={4} />
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<IconMail size={40} strokeWidth={1.5} />}
        text={
          isRemote
            ? "还没有私信——去玩家主页点「私信」开启对话"
            : "服务器不可达，暂时无法加载私信（离线演示不提供假对话）"
        }
      />
    );
  }
  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <ConversationList items={items} />
      {hasMore ? (
        <Button variant="secondary" block loading={loadingMore} onClick={() => void loadMore()}>
          加载更多会话
        </Button>
      ) : null}
    </div>
  );
}
