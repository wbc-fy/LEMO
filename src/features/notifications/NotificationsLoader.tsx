"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Cover from "@/components/ui/Cover";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { IconBell, IconChevronRight } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getNotificationReadAt, getNotifications, subscribeNotifications, type NotificationEvent } from "@/lib/api";
import { q, rk, type Row } from "@/lib/api/core";
import { pb } from "@/lib/pocketbase";
import type { AppNotification, NotificationKind } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

function applyEvent(items: AppNotification[], event: NotificationEvent) {
  const remaining = items.filter((item) => item.id !== event.item.id);
  return event.action === "delete" ? remaining : [event.item, ...remaining];
}

function dateHeading(value: string) {
  const day = new Date(value.replace(" ", "T"));
  if (Number.isNaN(day.getTime())) return "更早";
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return "今天";
  if (day.toDateString() === yesterday.toDateString()) return "昨天";
  return day.toLocaleDateString("zh-CN");
}

function NotificationList({ kinds }: { kinds?: NotificationKind[] }) {
  const router = useRouter();
  const [list, setList] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [readAt, setReadAt] = useState<string | null>(null);
  const [actionState, setActionState] = useState("");
  const [missing, setMissing] = useState<Set<string>>(() => new Set());
  const [opening, setOpening] = useState("");

  useEffect(() => {
    let active = true;
    let initialized = false;
    const queued: NotificationEvent[] = [];
    const subscription = subscribeNotifications((event) => {
      if (!active) return;
      if (!initialized) queued.push(event);
      else setList((previous) => applyEvent(previous ?? [], event));
    });
    setError(false);
    void getNotifications({ strict: true }).then((items) => {
      if (!active) return;
      initialized = true;
      setList(queued.reduce(applyEvent, items));
    }).catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
      void subscription.then((unsubscribe) => unsubscribe());
    };
  }, [retry]);

  useEffect(() => {
    let active = true;
    function refresh() { void getNotificationReadAt().then((cursor) => { if (active) setReadAt(cursor); }); }
    refresh();
    window.addEventListener("lemo:notifications-read", refresh);
    return () => {
      active = false;
      window.removeEventListener("lemo:notifications-read", refresh);
    };
  }, []);

  async function openTarget(item: AppNotification) {
    setOpening(item.id);
    setActionState("");
    try {
      if (item.postId) {
        await pb().collection("posts").getFirstListItem(
          `legacyId=${q(item.postId)} && status="published"`,
          { fields: "id", requestKey: rk() },
        );
        router.push(`/posts/${encodeURIComponent(item.postId)}`);
      } else if (item.actorId) {
        const actor = await pb().collection("users").getOne<Row>(item.actorId, { fields: "handle", requestKey: rk() });
        if (typeof actor.handle === "string" && actor.handle) router.push(`/u/${encodeURIComponent(actor.handle)}`);
        else setMissing((previous) => new Set(previous).add(item.id));
      }
    } catch (error) {
      if ((error as { status?: number })?.status === 404) {
        setMissing((previous) => new Set(previous).add(item.id));
      } else setActionState("目标暂时无法打开，请重试");
    } finally {
      setOpening("");
    }
  }

  const groups = new Map<string, AppNotification[]>();
  const visible = (list ?? []).filter((item) => !kinds || kinds.includes(item.kind));
  visible.sort((a, b) => b.time.localeCompare(a.time));
  for (const item of visible) {
    const heading = dateHeading(item.time);
    const group = groups.get(heading) ?? [];
    group.push(item);
    groups.set(heading, group);
  }
  return (
    <div className="lm-v31-notifications">
      {actionState ? <p role="status" className="lm-meta">{actionState}</p> : null}
      {error ? <ErrorBox desc="通知加载失败，请重试" onRetry={() => setRetry((value) => value + 1)} /> : null}
      {!error && !list ? <SkeletonRows count={4} /> : null}
      {!error && list && !visible.length ? <EmptyState icon={<IconBell size={36} />} text={kinds ? "暂时没有这类通知" : "暂时没有通知"} /> : null}
      {[...groups].map(([day, items]) => (
        <section key={day}>
          <h2 className="lm-section-title">{day}</h2>
          {items.map((item) => {
            const unavailable = missing.has(item.id);
            const unread = readAt !== null && Boolean(item.created && item.created.replace("T", " ") > readAt);
            const interactive = !unavailable && Boolean(item.postId || (item.kind === "follow" && item.actorId));
            const content = (
              <>
                <Cover cover={item.actorAvatar} height={44} className="lm-v31-notifications__avatar" />
                <span className="lm-list-item__main">
                  <span>{item.actorName ? <b>{item.actorName} </b> : null}{item.text}</span>
                  <span className="lm-meta">{unread ? <span className="lm-sr-only">未读 · </span> : null}{unavailable ? "原内容已不可访问 · " : ""}{timeAgo(item.time)}</span>
                </span>
                {unread ? <span className="lm-v31-unread-dot" aria-hidden /> : interactive ? <IconChevronRight size={16} aria-hidden /> : null}
              </>
            );
            return interactive ? (
              <button type="button" key={item.id} className="lm-list-item" disabled={opening === item.id} onClick={() => void openTarget(item)}>{content}</button>
            ) : <div key={item.id} className="lm-list-item">{content}</div>;
          })}
        </section>
      ))}
    </div>
  );
}

export default function NotificationsLoader({ kinds }: { kinds?: NotificationKind[] }) {
  const { user, ready, loggedOut } = useAuth();
  if (!ready) return <SkeletonRows count={4} />;
  if (loggedOut || !user) return <LoginPrompt title="登录后查看通知" />;
  return <NotificationList key={user.id} kinds={kinds} />;
}
