"use client";

import CaseBadge from "@/features/copyright/CaseBadge";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconBell, IconChevronRight, IconComment, IconHeart, IconUser } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import {
  getNotificationReadAt, getNotifications, isUnread, markNotifsSeen, markPublicationSeen, refreshNotificationTarget, subscribeNotifications,
  type NotificationItem, type NotificationPage, type NotificationFilter,
} from "@/lib/api/notifications";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { toolsOnly } from "@/lib/api/core/site-routing";
import { internationalEdition } from "@/lib/config";
import { observePublications, publicationVersion } from "@/lib/edition/session";
import { timeAgo } from "@/lib/utils";
import { notificationGroups } from "./notification-groups";

const filters = [
  { key: "feedback", label: "收到的赞", Icon: IconHeart },
  { key: "follow", label: "新增关注", Icon: IconUser },
  { key: "comment", label: "评论回复", Icon: IconComment },
] as const;

function subscribeSession(notify: () => void) {
  return pb().authStore.onChange(notify);
}

function NotificationFrame({ standalone, action, children }: {
  standalone: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      {standalone ? <TopBar title="消息通知" showBack backHref={toolsOnly ? "/" : "/messages"} className="lm-notify-header">{action}</TopBar> : null}
      <section className={standalone ? "lm-page lm-notify lm-notify--standalone" : "lm-notify"} aria-label="消息通知">
        {!standalone && action ? <div className="lm-notify__toolbar">{action}</div> : null}
        {children}
      </section>
    </>
  );
}

export default function NotificationsLoader({ standalone = false, active = true }: { standalone?: boolean; active?: boolean }) {
  const ownerId = useSyncExternalStore(subscribeSession, sessionUserId, () => null);
  const version = useSyncExternalStore(observePublications, publicationVersion, () => 0);
  const { ready, isRemote, refresh } = useAuth();
  const centerKey = internationalEdition ? ownerId + ":" + version + ":" + active : ownerId;
  if (ownerId) return <NotificationCenter key={centerKey} ownerId={ownerId} standalone={standalone} active={active} />;
  return (
    <NotificationFrame standalone={standalone}>
      {!ready ? <SkeletonRows count={4} /> : isRemote ? <LoginPrompt title="登录后查看通知" /> :
        <ErrorBox desc="暂时无法连接通知服务" onRetry={() => void refresh()} />}
    </NotificationFrame>
  );
}

function NotificationCenter({ ownerId, standalone, active }: { ownerId: string; standalone: boolean; active: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [page, setPage] = useState<NotificationPage | null>(null);
  const [readAt, setReadAt] = useState("");
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [updates, setUpdates] = useState(false);
  const [busy, setBusy] = useState(false);
  const [marking, setMarking] = useState(false);
  const [initialError, setInitialError] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const pendingUpdate = useRef(0);
  const request = useRef(false);
  const targeted = useRef<string | null>(null);

  const reload = useRef<() => boolean>(() => false);
  reload.current = () => {
    if (!page?.publication) return false;
    void load(false, true);
    return true;
  };

  async function load(more = false, recheck = false) {
    if (request.current || (more && !page?.next)) return;
    request.current = true;
    setBusy(true);
    setInitialError(false);
    setMoreError(false);
    const version = pendingUpdate.current;
    try {
      const [data, bound] = await Promise.all([
        getNotifications(ownerId, more ? page?.next ?? undefined : undefined, filter), getNotificationReadAt(ownerId),
      ]);
      // 恢复可见时重查已展开范围，避免保留撤权前的标题和链接。
      while (recheck && data.next && data.items.length < (page?.items.length ?? 0)) {
        const older = await getNotifications(ownerId, data.next, filter);
        data.items.push(...older.items);
        data.next = older.next;
      }
      if (sessionUserId() !== ownerId) return;
      setReadAt((current) => current > bound ? current : bound);
      setPage((previous) => {
        if (previous?.publication && data.publication) {
          data.publication.read = Math.max(previous.publication.read, data.publication.read);
        }
        if (!more || !previous) return data;
        const seen = new Set(previous.items.map((item) => item.id));
        return { ...previous, next: data.next, items: [...previous.items, ...data.items.filter((item) => !seen.has(item.id))] };
      });
      if (!more && version === pendingUpdate.current) setUpdates(false);
    } catch {
      if (more) setMoreError(true);
      else {
        if (page?.publication) setPage(null);
        setInitialError(true);
      }
    } finally {
      request.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (active && !page && !initialError) void load();
  }, [active, page, initialError, filter]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    let stop: (() => void) | undefined;
    let connecting = false;
    const onChange = () => {
      if (!alive) return;
      pendingUpdate.current++;
      setUpdates(true);
    };
    const syncRead = () => {
      if (internationalEdition && reload.current()) return;
      void getNotificationReadAt(ownerId).then((bound) => {
        if (alive && sessionUserId() === ownerId) setReadAt((current) => current > bound ? current : bound);
      }).catch(() => {});
    };
    const subscribe = () => {
      if (connecting) return;
      connecting = true;
      stop?.();
      void subscribeNotifications(onChange, ownerId, syncRead).then((cleanup) => {
        connecting = false;
        if (alive) stop = cleanup;
        else cleanup();
      });
    };
    const resume = () => { syncRead(); onChange(); subscribe(); };
    const onVisibility = () => { if (!document.hidden) syncRead(); };
    subscribe();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      stop?.();
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active, ownerId]);

  async function readAll() {
    if (!page || marking) return;
    setMarking(true);
    try {
      const local = page.publication;
      if (local && local.latest > local.read) {
        const read = await markPublicationSeen(local.scope, local.latest);
        setPage(current => current?.publication?.scope === local.scope
          ? { ...current, publication: { ...current.publication, read } } : current);
      }
      if (page.latest > readAt) {
        const bound = await markNotifsSeen(ownerId, page.latest);
        setReadAt((current) => current > bound ? current : bound);
      }
    } catch {
      toast.show("标记已读失败，请重试", "error");
    } finally {
      setMarking(false);
    }
  }

  async function openTarget(item: NotificationItem) {
    if (targeted.current) return;
    targeted.current = item.id;
    try {
      const target = await refreshNotificationTarget(item, ownerId);
      if (sessionUserId() !== ownerId) return;
      if (target?.href) router.push(target.href);
      else setPage((previous) => previous && {
        ...previous, items: item.event ? previous.items.filter(row => row.id !== item.id) : previous.items.map((row) => row.id === item.id ? { ...row, target: null } : row),
      });
      if (!target?.href && item.event) reload.current();
      if (!target?.href) toast.show("相关内容已删除或不可访问", "info");
    } catch {
      if (item.event) reload.current();
      toast.show("暂时无法检查相关内容，请重试", "error");
    } finally {
      targeted.current = null;
    }
  }

  const rows = page?.items ?? [];
  const unreadRows = rows.filter(item => isUnread(item, readAt, page));
  const groups = notificationGroups(unreadOnly ? unreadRows : rows);
  const local = page?.publication;
  const action = page && (page.latest || local?.latest) ? (
    <button className="lm-notify__read" type="button" disabled={marking || (page.latest <= readAt && (!local || local.latest <= local.read))} onClick={() => void readAll()}>
      {marking ? "标记中…" : "全部已读"}
    </button>
  ) : null;

  return (
    <NotificationFrame standalone={standalone} action={action}>
      <CaseBadge />
      {!toolsOnly && <div className="lm-notify__filters" role="group" aria-label="通知分类">
        {filters.map(({ key, label, Icon }) => (
          <button key={key} type="button" aria-pressed={key === filter} disabled={busy}
            onClick={() => {
              setFilter(filter === key ? "all" : key);
              setPage(null);
              setInitialError(false);
            }}>
            <Icon size={22} aria-hidden /><span>{label}</span>
          </button>
        ))}
      </div>}
      {page && <div className="lm-flow-row">
        <button aria-pressed={unreadOnly} onClick={() => setUnreadOnly(!unreadOnly)}>只看未读</button>
        {unreadRows.length > 0 && <span className="lm-meta" role="status">{unreadRows.length} 条未读</span>}
      </div>}
      {page && (updates || initialError) ? (
        <div className="lm-notify__updates">
          <button type="button" className="lm-btn lm-btn--soft" disabled={busy} onClick={() => void load()}>
            {initialError ? "更新失败，重试" : "查看最新通知"}
          </button>
        </div>
      ) : null}
      {!page ? (initialError ? <ErrorBox desc="通知加载失败，请重试" onRetry={() => void load()} /> : <SkeletonRows count={4} />) : (
        <>
          {groups.length === 0 ? (
            <EmptyState icon={<IconBell size={32} aria-hidden />}
              text={unreadOnly ? (page.next ? "暂无未读，可加载更早通知" : "没有未读通知") : filter === "all" ? "暂时没有通知" : "暂时没有这一类通知"} />
          ) : groups.map(({ label, key, items }) => (
            <section className="lm-notify__group" key={key} aria-label={label}>
              <h2>{label}</h2>
              <ul>
                {items.map((item) => {
                  const unread = isUnread(item, readAt, page);
                  const content = (
                    <>
                      <span className="lm-notify__avatar" aria-hidden>
                        {item.actorAvatar ? <Cover cover={item.actorAvatar} height={44} artSize={20} /> :
                          item.kind === "system" ? <IconBell size={20} /> : <IconUser size={20} />}
                      </span>
                      <span className="lm-notify__copy">
                        <span className="lm-notify__text">
                          {item.actorName ? <strong>{item.actorName} </strong> : item.kind === "system" ? <strong>系统通知 </strong> : null}
                          {item.text}
                        </span>
                        <span className="lm-notify__detail">
                          {item.target === null ? "相关内容已删除或不可访问 · " : item.target?.title ? `${item.target.title} · ` : null}
                          <time dateTime={item.time}>{timeAgo(item.time)}</time>
                        </span>
                      </span>
                      {unread ? <span className="lm-notify__dot"><span className="lm-sr-only">未读</span></span> :
                        item.target ? <IconChevronRight size={15} className="lm-notify__arrow" aria-hidden /> : null}
                    </>
                  );
                  return (
                    <li key={item.id}>
                      {item.target ? (
                        <Link className="lm-notify__row" href={item.target.href} prefetch={false} onNavigate={(event) => {
                          event.preventDefault();
                          void openTarget(item);
                        }}>{content}</Link>
                      ) : <div className="lm-notify__row">{content}</div>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {page.next ? (
            <div className="lm-notify__more">
              <Button variant="soft" loading={busy} onClick={() => void load(true)}>
                {moreError ? "加载失败，重试" : "加载更早通知"}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </NotificationFrame>
  );
}
