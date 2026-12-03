"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ErrorBox, EmptyState, SkeletonRows } from "@/components/ui/States";
import Button from "@/components/ui/Button";
import { IconMail } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getConversations, subscribeInbox, type ConversationCursor } from "@/lib/api/messages";
import { pb, sessionUserId } from "@/lib/pocketbase";
import type { ConversationCard } from "@/lib/types";
import ConversationList from "./ConversationList";

function subscribeSession(notify: () => void) {
  return pb().authStore.onChange(notify);
}

export default function MessagesLoader() {
  const { ready, isRemote, refresh } = useAuth();
  const ownerId = useSyncExternalStore(subscribeSession, sessionUserId, () => null);
  if (!ready) return <SkeletonRows count={4} />;
  if (!ownerId && !isRemote) {
    return <ErrorBox desc="暂时无法连接私信服务，请重试。" onRetry={() => void refresh()} />;
  }
  if (!ownerId) return <LoginPrompt title="登录后查看私信" />;
  return <Inbox key={ownerId} ownerId={ownerId} />;
}

function Inbox({ ownerId }: { ownerId: string }) {
  const [items, setItems] = useState<ConversationCard[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<"refresh" | "more" | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sessionLost, setSessionLost] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const pages = useRef(1);
  const cursor = useRef<ConversationCursor | undefined>(undefined);
  const generation = useRef(0);
  const loading = useRef(false);
  const refreshing = useRef(true);
  const ensureSubscription = useRef<(() => void) | undefined>(undefined);
  const refresh = useCallback(() => {
    generation.current += 1;
    refreshing.current = true;
    setRefreshTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const marker = generation.current;
    const count = pages.current;
    async function pull() {
      try {
        let next = await getConversations(ownerId);
        const byPeer = new Map(next.items.map((item) => [item.peerId, item]));
        for (let page = 1; page < count && next.hasMore; page += 1) {
          if (!active || generation.current !== marker) return;
          const last = next.items.at(-1);
          if (!last) break;
          next = await getConversations(ownerId, { time: last.lastTime, id: last.lastMessageId });
          for (const item of next.items) if (!byPeer.has(item.peerId)) byPeer.set(item.peerId, item);
        }
        if (active && generation.current === marker) {
          const tail = next.items.at(-1);
          cursor.current = tail ? { time: tail.lastTime, id: tail.lastMessageId } : undefined;
          setItems([...byPeer.values()]);
          setHasMore(next.hasMore);
          setError(null);
          ensureSubscription.current?.();
        }
      } catch (reason) {
        if (active && generation.current === marker) {
          if (sessionUserId() !== ownerId || (reason as { status?: number } | null)?.status === 401) {
            setItems(null);
            setSessionLost(true);
          } else setError("refresh");
        }
      } finally {
        if (active && generation.current === marker) refreshing.current = false;
      }
    }
    void pull();
    return () => { active = false; };
  }, [ownerId, refreshTick]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    let connecting = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 350);
    };
    const resume = () => { schedule(); connect(); };
    const onVisibility = () => { if (document.visibilityState === "visible") resume(); };
    const connect = () => {
      if (connecting || unsubscribe) return;
      connecting = true;
      void subscribeInbox(schedule, { includeSent: true, ownerId }).then((stop) => {
        connecting = false;
        if (active) unsubscribe = stop ?? undefined;
        else stop?.();
      });
    };
    ensureSubscription.current = connect;
    connect();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribe?.();
      ensureSubscription.current = undefined;
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ownerId, refresh]);

  async function loadMore() {
    const before = cursor.current;
    if (!before || loading.current || refreshing.current) return;
    loading.current = true;
    setLoadingMore(true);
    const marker = generation.current;
    try {
      const result = await getConversations(ownerId, before);
      if (generation.current !== marker) return;
      const tail = result.items.at(-1);
      cursor.current = tail ? { time: tail.lastTime, id: tail.lastMessageId } : undefined;
      pages.current += 1;
      setItems((previous) => {
        const known = new Set(previous?.map((item) => item.peerId));
        return [...(previous ?? []), ...result.items.filter((item) => !known.has(item.peerId))];
      });
      setHasMore(result.hasMore);
      setError(null);
    } catch (reason) {
      if (generation.current === marker) {
        if (sessionUserId() !== ownerId || (reason as { status?: number } | null)?.status === 401) {
          setItems(null);
          setSessionLost(true);
        } else setError("more");
      }
    } finally {
      loading.current = false;
      setLoadingMore(false);
    }
  }

  if (sessionLost) return <LoginPrompt title="登录状态已失效，请重新登录后查看私信" />;
  if (!items?.length) {
    if (error) return <ErrorBox desc="私信暂时无法加载，请重试。" onRetry={refresh} />;
    if (!items) return <SkeletonRows count={4} />;
    return <EmptyState icon={<IconMail size={40} strokeWidth={1.5} />} text="还没有私信" />;
  }
  return (
    <div className="lm-msg-inbox">
      {error === "refresh" ? (
        <div className="lm-msg-inbox__notice">
          <p className="lm-meta" role="status">暂时无法同步，当前显示最近加载的会话。</p>
          <Button type="button" variant="soft" onClick={refresh}>重试</Button>
        </div>
      ) : null}
      <ConversationList items={items} />
      {error === "more" ? <p className="lm-meta" role="status">更多会话加载失败，请重试。</p> : null}
      {hasMore && error !== "refresh" ? (
        <Button type="button" variant="soft" className="lm-msg-inbox__more" loading={loadingMore} onClick={() => void loadMore()}>
          {error === "more" ? "重试加载更多" : "加载更多会话"}
        </Button>
      ) : null}
    </div>
  );
}
