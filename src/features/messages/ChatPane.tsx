"use client";

import { confirmAction } from "@/components/ui/ActionDialog";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconMore } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import ReportSheet from "@/features/feed/ReportSheet";
import {
  blockUser,
  getMessages,
  getMyBlockOn,
  getPeerProfile,
  hideMessage,
  markMessagesRead,
  newMessageToken,
  sendMessage,
  subscribeMessages,
  unblockUser,
} from "@/lib/api";
import { pb, sessionUserId } from "@/lib/pocketbase";
import type { PrivateMessageRow, User } from "@/lib/types";
import { mergeChatMessages, startsChatTimeGroup, formatChatTime } from "./chat-timeline";
import MessageBubble from "./MessageBubble";
import MessageInput from "./MessageInput";

function subscribeSession(notify: () => void) {
  return pb().authStore.onChange(notify);
}

function denied(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  return status === 401 || status === 403;
}

export default function ChatPane({ userId }: { userId: string }) {
  const { ready, isRemote, refresh } = useAuth();
  const ownerId = useSyncExternalStore(subscribeSession, sessionUserId, () => null);
  if (ownerId && ownerId !== userId) {
    return <ChatSession key={`${ownerId}:${userId}`} ownerId={ownerId} userId={userId} />;
  }

  return (
    <>
      <TopBar title="私信" className="lm-msg-header" showBack backHref="/messages" />
      <div className="lm-page lm-msg-page">
        {!ready ? <SkeletonRows count={4} /> : ownerId ? (
          <EmptyState text="不能和自己聊天，请从其他玩家的主页发起私信" />
        ) : isRemote ? (
          <LoginPrompt title="登录后使用私信" />
        ) : (
          <ErrorBox desc="暂时无法连接私信服务" onRetry={() => void refresh()} />
        )}
      </div>
    </>
  );
}

type ChatCursor = Pick<PrivateMessageRow, "created" | "id">;

function ChatSession({ ownerId, userId }: { ownerId: string; userId: string }) {
  const toast = useToast();
  const [peer, setPeer] = useState<User | null>(null);
  const [items, setItems] = useState<PrivateMessageRow[] | null>(null);
  const [start, setStart] = useState<ChatCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [initialError, setInitialError] = useState("");
  const [olderError, setOlderError] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [reload, setReload] = useState(0);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [connected, setConnected] = useState(false);
  const [permissionLost, setPermissionLost] = useState(false);
  const [peerRejected, setPeerRejected] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [messageAction, setMessageAction] = useState<{ id: string; mine: boolean } | null>(null);
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  const [newMessages, setNewMessages] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [visible, setVisible] = useState(() => !document.hidden);

  const stream = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement | null>(null);
  const messageTrigger = useRef<HTMLButtonElement | null>(null);
  const olderBoundary = useRef<ChatCursor | null>(null);
  const prependHeight = useRef<number | null>(null);
  const followBottom = useRef(true);
  const incomingSeen = useRef<ChatCursor | undefined>(undefined);
  const pending = useRef<{ text: string; token: string } | null>(null);
  const hidden = useRef(new Set<string>());
  const visibleIds = useRef<string[]>([]);
  useEffect(() => { visibleIds.current = items?.map(item => item.id) ?? []; }, [items]);

  useEffect(() => {
    let active = true;
    setInitialError("");
    Promise.all([getMessages(userId, ownerId), getPeerProfile(userId), getMyBlockOn(userId)])
      .then(([result, profile, block]) => {
        if (!active || sessionUserId() !== ownerId) return;
        const chrono = [...result.items].reverse();
        setPeer(profile);
        setBlocked(block);
        setHasMore(result.hasMore);
        setPermissionLost(false);
        olderBoundary.current = chrono[0] ?? null;
        incomingSeen.current = chrono.findLast((msg) => msg.recipientId === ownerId);
        setStart(chrono.at(-1) ?? { created: "1970-01-01 00:00:00.000Z", id: "" });
        setItems(chrono);
      }).catch((error: unknown) => {
        if (!active) return;
        if (denied(error)) setPermissionLost(true);
        setInitialError(denied(error) ? "登录或私信权限已失效" : "聊天记录加载失败");
      });
    return () => { active = false; };
  }, [ownerId, userId, reload]);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    const onVisibility = () => setVisible(!document.hidden);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!start || permissionLost) return;
    let active = true;
    let connecting = false;
    let stop: (() => void) | null = null;
    const connect = () => {
      if (!active || stop || connecting || !navigator.onLine) return;
      connecting = true;
      void subscribeMessages(userId, ownerId, (event) => {
        if (!active) return;
        if (event.action === "hidden") {
          hidden.current.add(event.id);
          setItems((current) => current?.filter((msg) => msg.id !== event.id) ?? null);
        } else {
          const message = event.message;
          setItems((current) => current && !hidden.current.has(message.id) ? mergeChatMessages(current, [message]) : current);
        }
      }, (isConnected) => {
        if (active) setConnected(isConnected);
      }, start, () => visibleIds.current).then((cleanup) => {
        connecting = false;
        if (active) stop = cleanup;
        else cleanup?.();
      });
    };
    window.addEventListener("online", connect);
    const timer = window.setInterval(connect, 10000);
    connect();
    return () => {
      active = false;
      window.removeEventListener("online", connect);
      window.clearInterval(timer);
      stop?.();
    };
  }, [ownerId, userId, start, permissionLost]);

  useLayoutEffect(() => {
    const node = stream.current;
    if (!node) return;
    if (prependHeight.current !== null) {
      node.scrollTop += node.scrollHeight - prependHeight.current;
      prependHeight.current = null;
    } else if (followBottom.current) {
      node.scrollTop = node.scrollHeight;
    }
  }, [items]);

  useEffect(() => {
    const node = stream.current;
    if (!node) return;
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (followBottom.current) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const newestIncoming = items?.findLast((msg) => msg.recipientId === ownerId);
  const newestIsFromPeer = newestIncoming?.id;
  useEffect(() => {
    if (!newestIncoming) return;
    const seen = incomingSeen.current;
    if (seen && (seen.created > newestIncoming.created ||
        (seen.created === newestIncoming.created && seen.id >= newestIncoming.id))) return;
    if (!followBottom.current) setNewMessages(true);
    incomingSeen.current = newestIncoming;
  }, [newestIncoming]);
  useEffect(() => {
    if (start && atBottom && visible && !offline && !permissionLost) {
      void markMessagesRead(userId);
    }
  }, [start, newestIsFromPeer, userId, atBottom, visible, offline, connected, permissionLost]);

  const onScroll = () => {
    const node = stream.current;
    if (!node) return;
    const next = node.scrollHeight - node.scrollTop - node.clientHeight <= 32;
    followBottom.current = next;
    setAtBottom(next);
    if (next) setNewMessages(false);
  };

  const jumpToLatest = () => {
    followBottom.current = true;
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
    setAtBottom(true);
    setNewMessages(false);
  };

  async function loadOlder() {
    if (!olderBoundary.current || loadingOlder) return;
    setOlderError(false);
    setLoadingOlder(true);
    try {
      const next = await getMessages(userId, ownerId, olderBoundary.current);
      if (sessionUserId() !== ownerId) return;
      const tail = next.items.at(-1);
      if (tail) olderBoundary.current = tail;
      followBottom.current = false;
      const node = stream.current;
      if (tail && node) prependHeight.current = node.scrollHeight;
      setItems((current) => current ? mergeChatMessages(current, next.items.filter((m) => !hidden.current.has(m.id))) : current);
      setHasMore(next.hasMore);
    } catch (error) {
      if (denied(error)) setPermissionLost(true);
      setOlderError(true);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleSend(text: string): Promise<string | null> {
    if (offline || sessionUserId() !== ownerId || permissionLost || blocked || peerRejected) return "当前无法发送私信";
    if (pending.current?.text !== text) pending.current = { text, token: newMessageToken() };
    try {
      const message = await sendMessage(userId, text, pending.current.token);
      if (sessionUserId() !== ownerId) return "登录已失效";
      pending.current = null;
      jumpToLatest();
      setItems((current) => current && !hidden.current.has(message.id) ? mergeChatMessages(current, [message]) : current);
      return null;
    } catch (error) {
      if (denied(error)) setPermissionLost(true);
      if (error instanceof Error) {
        if (error.message.includes("对方拒收你的私信")) setPeerRejected(true);
        if (error.message.includes("你已将对方加入黑名单")) setBlocked(true);
        return error.message;
      }
      return "发送失败，请稍后重试";
    }
  }

  async function handleHide(id: string) {
    try {
      await hideMessage(id);
      hidden.current.add(id);
      setItems((current) => current?.filter((msg) => msg.id !== id) ?? null);
      toast.show("已隐藏该消息", "success");
    } catch (error) {
      toast.show(error instanceof Error ? error.message : "隐藏失败，请重试", "error");
    }
  }

  const name = peer?.name ?? "私信";
  const profileHref = peer?.handle ? `/u/${peer.handle}` : null;
  const unavailable = permissionLost ? "登录或私信权限已失效，请重新进入会话" : offline ? "网络已离线，恢复后可以发送" : peerRejected ? "对方拒收你的私信" : "";

  async function changeBlock() {
    if (blockBusy || offline || permissionLost || sessionUserId() !== ownerId) return;
    if (!blocked && !await confirmAction("加入黑名单", `将「${name}」加入黑名单？双方将无法互发私信。`)) return;
    setBlockBusy(true);
    try {
      if (blocked) await unblockUser(userId, ownerId);
      else await blockUser(userId, ownerId);
      setBlocked(!blocked);
      setShowActions(false);
      toast.show(blocked ? "已解除拉黑" : "已加入黑名单", "success");
    } catch (error) {
      toast.show(error instanceof Error ? error.message : "操作失败，请稍后重试", "error");
    } finally {
      setBlockBusy(false);
    }
  }

  const peerTitle = profileHref ? <Link className="lm-msg-header__name" href={profileHref}>{name}</Link> : name;
  const actions = items && peer ? (
    <button type="button" className="lm-icon-btn" aria-label="会话操作" aria-haspopup="dialog"
      onClick={(event) => {
        moreButton.current = event.currentTarget;
        setShowActions(true);
      }}>
      <IconMore size={22} aria-hidden />
    </button>
  ) : null;

  return (
    <>
      <TopBar title={<><span className="lm-msg-header__mobile">{peerTitle}</span><span className="lm-msg-header__desktop">私信</span></>}
        className="lm-msg-header" showBack backHref="/messages">
        {actions ? <span className="lm-msg-header__mobile">{actions}</span> : null}
      </TopBar>
      <section className="lm-msg-chat" aria-label="私信会话">
        {peer ? (
          <header className="lm-msg-chat__desktop-header">
            <h1>{peerTitle}</h1>
            {actions}
          </header>
        ) : null}
        {items && !offline && !connected && !permissionLost ? (
          <p className="lm-msg-chat__connection" role="status">正在连接实时消息</p>
        ) : null}
        <div className="lm-msg-chat__body">
          <div className="lm-msg-pane" role="region" aria-label="聊天记录" tabIndex={0} ref={stream} onScroll={onScroll}>
            {!items ? (
              initialError ? (
                <ErrorBox desc={initialError} onRetry={() => setReload((n) => n + 1)} />
              ) : <SkeletonRows count={4} />
            ) : (
              <>
                {hasMore ? (
                  <Button variant="soft" size="sm" loading={loadingOlder} disabled={offline || permissionLost}
                    onClick={() => void loadOlder()} className="lm-msg-chat__older">
                    {olderError ? "加载失败，重试" : "加载更早消息"}
                  </Button>
                ) : null}
                {items.length === 0 && !hasMore ? <EmptyState text="暂无消息" /> : null}
                {items.map((message, index) => (
                  <div key={message.id}>
                    {startsChatTimeGroup(message, items[index - 1]) ? (
                      <time className="lm-msg-chat__time" dateTime={message.created.replace(" ", "T")}>
                        {formatChatTime(message.created)}
                      </time>
                    ) : null}
                    <MessageBubble message={message} mine={message.senderId === ownerId}
                      avatar={peer?.avatar} onActions={(trigger) => {
                        messageTrigger.current = trigger;
                        setMessageAction({ id: message.id, mine: message.senderId === ownerId });
                      }} />
                  </div>
                ))}
              </>
            )}
          </div>
          {newMessages ? (
            <button type="button" className="lm-btn lm-btn--secondary lm-msg-chat__latest" onClick={jumpToLatest}>
              有新消息 ↓
            </button>
          ) : null}
        </div>
        {items ? (
          <MessageInput onSubmit={handleSend} unavailable={unavailable} blocked={blocked} blockBusy={blockBusy}
            onUnblock={() => void changeBlock()} />
        ) : null}
      </section>
      <Sheet open={showActions} onClose={() => setShowActions(false)} title="会话操作"
        returnFocus={() => moreButton.current?.focus()}>
        <div className="lm-msg-chat__actions">
          {profileHref ? <Link className="lm-btn lm-btn--secondary" href={profileHref}>查看对方主页</Link> : null}
          <Button variant="soft" loading={blockBusy} disabled={offline || permissionLost} onClick={() => void changeBlock()}>
            {blocked ? "解除拉黑" : "加入黑名单"}
          </Button>
        </div>
      </Sheet>
      <Sheet open={messageAction !== null} onClose={() => setMessageAction(null)} title="消息操作"
        returnFocus={() => {
          if (messageTrigger.current?.isConnected) messageTrigger.current.focus();
          else stream.current?.focus();
        }}>
        <div className="lm-msg-chat__actions">
          <Button variant="soft" disabled={offline || permissionLost} onClick={async () => {
            if (!messageAction || !await confirmAction("隐藏消息", "隐藏这条消息？对方仍然可以看到原消息。")) return;
            void handleHide(messageAction.id);
            setMessageAction(null);
          }}>隐藏消息</Button>
          {messageAction && !messageAction.mine ? (
            <Button variant="secondary" disabled={offline || permissionLost} onClick={() => {
              setReportTarget(messageAction.id);
              setMessageAction(null);
            }}>举报消息</Button>
          ) : null}
        </div>
      </Sheet>
      <ReportSheet open={reportTarget !== null} onClose={() => setReportTarget(null)}
        targetKind="message" targetId={reportTarget ?? ""} targetLabel="私信" />
    </>
  );
}
