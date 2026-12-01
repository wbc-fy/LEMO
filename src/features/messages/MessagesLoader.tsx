"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorBox, EmptyState, SkeletonRows } from "@/components/ui/States";
import Button from "@/components/ui/Button";
import { IconMail } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getConversations, mergeConversationPages, subscribeInbox } from "@/lib/api";
import type { ConversationsPage } from "@/lib/types";
import ConversationList from "./ConversationList";

export default function MessagesLoader() {
  const { user, loggedOut, ready, isLoggedIn, isRemote, refresh } = useAuth();
  const uid = isLoggedIn && isRemote ? user?.id : undefined;
  if (!ready) return <SkeletonRows count={4} />;
  if (loggedOut) return <LoginPrompt title="登录后查看私信" />;
  if (!uid) return <ErrorBox title="暂时无法连接消息服务" onRetry={() => void refresh()} />;
  return <ConversationResults key={uid} />;
}

function ConversationResults() {
  const [data, setData] = useState<ConversationsPage | null>(null);
  const [error, setError] = useState<"refresh" | "more" | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;
    async function refresh() {
      const ticket = ++request.current;
      setLoadingMore(false);
      try {
        const next = await getConversations({ page: 1, strict: true });
        if (active && request.current === ticket) {
          setError(null);
          setData(next);
        }
      } catch {
        if (active && request.current === ticket) setError("refresh");
      }
    }
    function schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 600);
    }
    void refresh();
    void subscribeInbox(schedule).then((fn) => {
      if (active) unsubscribe = fn;
      else fn();
    });
    window.addEventListener("online", schedule);
    window.addEventListener("focus", schedule);
    return () => {
      active = false;
      request.current++;
      if (timer) clearTimeout(timer);
      unsubscribe?.();
      window.removeEventListener("online", schedule);
      window.removeEventListener("focus", schedule);
    };
  }, [reloadTick]);

  async function loadMore() {
    if (!data?.hasMore || loadingMore) return;
    const ticket = ++request.current;
    setLoadingMore(true);
    setError(null);
    try {
      const next = await getConversations({ page: data.page + 1, strict: true });
      if (request.current === ticket) {
        setData({ ...next, items: mergeConversationPages(data.items, next.items) });
      }
    } catch {
      if (request.current === ticket) setError("more");
    } finally {
      if (request.current === ticket) setLoadingMore(false);
    }
  }

  if (!data) {
    return error ? (
      <ErrorBox title="会话列表加载失败" onRetry={() => {
        setError(null);
        setReloadTick((value) => value + 1);
      }} />
    ) : <SkeletonRows count={4} />;
  }

  return (
    <div className="lm-col lm-v31-task-stack">
      {error === "refresh" ? <p className="lm-meta lm-v31-task-hint" role="status">连接中断，正在显示上次加载的会话。</p> : null}
      {data.items.length ? (
        <ConversationList items={data.items} />
      ) : (
        <EmptyState icon={<IconMail size={40} strokeWidth={1.5} />} text="还没有私信" />
      )}
      {error === "more" ? <ErrorBox title="加载更多会话失败" onRetry={() => void loadMore()} /> : null}
      {data.hasMore && error !== "more" ? (
        <Button type="button" variant="secondary" block loading={loadingMore} onClick={() => void loadMore()}>
          加载更多会话
        </Button>
      ) : null}
    </div>
  );
}
