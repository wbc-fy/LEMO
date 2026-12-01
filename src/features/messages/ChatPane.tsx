"use client";

/**
 * 聊天主岛（批次12）—— /messages/[userId] 页主体（瘦 RSC 壳只给 metadata+TopBar）。
 *
 * 职责链（规格 §5）：
 *  - 对端资料头：头像+名字 Link /u/[handle]（peer=null 回落 id 前缀，不留空白）；
 *  - 消息流：getMessages -created 拉取 → 反转成旧→新渲染；「加载更早消息」按钮
 *    续页 prepend（v1 显式按钮不做滚动探测——贴吧 web 同款分页语义；prepend 后
 *    恢复滚动位置差值），按 id 去重（新消息插入使页窗位移可能微量重叠）；
 *  - realtime：subscribeMessages（宽订阅窄判断，new append 去重 / hidden 移除）；
 *    自己另一台设备发的消息经 create 事件白得同步；
 *  - 已读：首屏加载完成后 markMessagesRead 一次 + 每收对端新消息补调
 *    （fire-and-forget 加速道；红点归零权威道=Badge 重挂载基线重拉，§3 教义）；
 *  - 发送：sendMessage 成功即 append 真实行（**无假成功临时气泡**——失败=就地红字
 *    +输入保留，敏感词/拉黑 400 中文文案直达）；
 *  - 拉黑语义：我拉黑对方 → 输入栏置灰+行内解除（getMyBlockOn 挂载单查）；
 *    被对方拉黑 → 反枚举不预展示，发送时 400「对方拒收你的私信.」诚实告知；
 *  - 隐藏：MessageBubble confirm 后 hideMessage + 本地移除 + toast；
 *  - 举报：ReportSheet targetKind="message"（本组件统一挂载——模态单层约束）；
 *  - isSelf 直访防御：userId===本人 → 空态不发请求（防给自己发私信）。
 *
 * 自动滚动：自己发送强制滚底；收新消息仅当已贴近底部（160px 阈值）才跟随
 * （用户上翻读历史时不打断——聊天 UI 通行语义）。
 */
import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Cover from "@/components/ui/Cover";
import Button from "@/components/ui/Button";
import TopBar from "@/components/ui/TopBar";
import { IconMore } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import ReportSheet from "@/features/feed/ReportSheet";
import {
  getMessages,
  getMyBlockOn,
  getPeerProfile,
  hideMessage,
  markMessagesRead,
  sendMessage,
  newMessageToken,
  subscribeMessages,
  unblockUser,
} from "@/lib/api";
import type { PrivateMessageRow, User } from "@/lib/types";
import MessageBubble from "./MessageBubble";
import MessageInput from "./MessageInput";

export default function ChatPane({ userId }: { userId: string }) {
  const { user, loggedOut, ready, isLoggedIn, isRemote, refresh } = useAuth();
  if (ready && isLoggedIn && isRemote && user?.id) {
    return <Conversation key={user.id} userId={userId} uid={user.id} />;
  }
  return (
    <>
      <TopBar title="私信" showBack backHref="/messages" />
      <div className="lm-page lm-task">
        {!ready ? <SkeletonRows count={4} /> : loggedOut
          ? <LoginPrompt title="登录后使用私信" />
          : <ErrorBox title="暂时无法连接消息服务" onRetry={() => void refresh()} />}
      </div>
    </>
  );
}

function Conversation({ userId, uid }: { userId: string; uid: string }) {
  const toast = useToast();
  const isSelf = userId === uid;

  const [peer, setPeer] = useState<User | null>(null);
  /* 展示序=旧→新（拉取 -created 新在前，装载时反转；append 直接 push） */
  const [items, setItems] = useState<PrivateMessageRow[] | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [newMessages, setNewMessages] = useState(false);
  const [offline, setOffline] = useState(false);
  const [composerHeight, setComposerHeight] = useState(0);
  const endBeforeResize = useRef(true);

  const bottomRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(false);
  /* 首屏只在第一次拿到消息时滚到底；之后「加载更早」的 prepend 不能抢滚动位 */
  const initialScrollRef = useRef(false);
  /* B5：重发复用同 token（超时重发/失败重试只产生一条）；成功一次才换新 */
  const pendingTokenRef = useRef<{ text: string; token: string } | null>(null);
  /* B5：首屏最后一行 = 重连补拉游标初值（load 完成后重订阅带上） */
  const [cursor0, setCursor0] = useState<{ created: string; id: string } | null>(null);

  /* 首屏：对端资料 + 第一页消息 + 我的拉黑态（三查并行）→ 置已读 */
  useEffect(() => {
    if (isSelf) {
      setItems(null);
      return;
    }
    let alive = true;
    setItems(null);
    setError("");
    setPage(1);
    Promise.all([getPeerProfile(userId), getMessages(userId, { page: 1, strict: true }), getMyBlockOn(userId)])
      .then(([p, res, blk]) => {
        if (!alive) return;
        setPeer(p);
        const chrono = orderedMessages(res.items);
        setItems(chrono);
        const last = chrono[chrono.length - 1];
        setCursor0(last ? { created: last.created, id: last.id } : null);
        setHasMore(res.hasMore);
        setBlocked(blk);
        // 加速道：进页即把「我收到的」未读全部置位（失败静默，权威道在 Badge 重挂载）
        void markMessagesRead(userId);
      })
      .catch(() => {
        if (alive) setError("聊天记录加载失败");
      });
    return () => {
      alive = false;
    };
  }, [uid, userId, isSelf, reloadTick]);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  /* realtime：宽订阅窄判断（位判断已在 messages.ts 收口），new append / hidden 移除 */
  useEffect(() => {
    if (isSelf || items === null) return;
    let active = true;
    let unsub: (() => void) | undefined;
    subscribeMessages(userId, (evt) => {
      if (!active) return;
      if (evt.action === "new") {
        if (evt.message.recipientId === uid) {
          if (nearBottom()) autoScrollRef.current = true;
          else setNewMessages(true);
        }
        setItems((prev) => {
          if (!prev) return prev;
          if (prev.some((m) => m.id === evt.message.id)) return prev; // 去重（自己发的已本地 append）
          return orderedMessages([...prev, evt.message]);
        });
        if (evt.message.recipientId === uid) void markMessagesRead(userId);
      } else {
        setItems((prev) => prev?.filter((m) => m.id !== evt.id) ?? prev);
      }
    }, cursor0 ?? undefined).then((fn) => {
      if (active) unsub = fn;
      else fn();
    });
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [uid, userId, isSelf, cursor0, items === null]);

  /* 首次进入会话：拉到的第一页是「最新 N 条」，必须直接落到最新一条，
     否则用户看到的是这一页里最早的消息，还以为会话没更新。 */
  useEffect(() => {
    if (!items || items.length === 0 || initialScrollRef.current) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        initialScrollRef.current = true;
        bottomRef.current?.scrollIntoView({ block: "end" });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [items]);

  /* 键盘弹起/收起会改变可视视口高度；原本贴在底部阅读时，跟随最新消息。 */
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !items || items.length === 0) return;
    const trackBottom = () => { endBeforeResize.current = nearBottom(); };
    const onResize = () => {
      if (endBeforeResize.current) requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: "end" }));
    };
    window.addEventListener("scroll", trackBottom, { passive: true });
    vv.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", trackBottom);
      vv.removeEventListener("resize", onResize);
    };
  }, [items]);

  /* items 变化后按需滚底（发送强制 / 收信仅贴底跟随） */
  useEffect(() => {
    if (autoScrollRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      autoScrollRef.current = false;
    }
  }, [items]);

  /** 加载更早：prepend + 恢复滚动位置（高度差值补偿），id 去重防页窗位移重叠 */
  const loadOlder = useCallback(async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    const prevHeight = document.documentElement.scrollHeight;
    const prevScrollY = window.scrollY;
    try {
      const next = await getMessages(userId, { page: page + 1, strict: true });
      setItems((prev) => {
        const seen = new Set((prev ?? []).map((m) => m.id));
        const older = [...next.items].reverse().filter((m) => !seen.has(m.id));
        return orderedMessages([...older, ...(prev ?? [])]);
      });
      setPage(next.page);
      setHasMore(next.hasMore);
      requestAnimationFrame(() => {
        window.scrollTo(0, prevScrollY + (document.documentElement.scrollHeight - prevHeight));
      });
    } catch {
      toast.show("早期消息加载失败，请重试", "error");
    } finally {
      setLoadingOlder(false);
    }
  }, [userId, page, loadingOlder, toast]);

  /** 发送（MessageInput 契约：null=成功清文本；字符串=就地红字，输入保留） */
  const handleSend = useCallback(
    async (text: string): Promise<string | null> => {
      try {
        if (pendingTokenRef.current?.text !== text) pendingTokenRef.current = { text, token: newMessageToken() };
        const row = await sendMessage(userId, text, pendingTokenRef.current.token);
        pendingTokenRef.current = null;
        autoScrollRef.current = true; // 自己发的强制滚底
        setItems((prev) => (prev?.some((m) => m.id === row.id) ? prev : orderedMessages([...(prev ?? []), row])));
        setNewMessages(false);
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : "发送失败，请稍后重试";
      }
    },
    [userId]
  );

  /** 隐藏一条（confirm 已在 MessageBubble 完成） */
  const handleHide = useCallback(
    async (id: string) => {
      try {
        await hideMessage(id);
        setItems((prev) => prev?.filter((m) => m.id !== id) ?? prev);
        toast.show("已隐藏该消息", "success");
      } catch (err) {
        toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
      }
    },
    [toast]
  );

  /** 行内解除拉黑（输入栏置灰态的唯一出口；/me/blocks 亦可管理） */
  const handleUnblock = useCallback(async () => {
    try {
      await unblockUser(userId);
      setBlocked(false);
      toast.show("已解除拉黑，可以正常互发私信", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    }
  }, [userId, toast]);

  /* 贴近底部判定（收新消息是否跟随滚动）。
     键盘弹起时布局视口高度不变、可视视口变矮，必须用 visualViewport 的高度，
     否则会把「已经被键盘遮住」误判成还在底部。 */
  function nearBottom(): boolean {
    if (typeof window === "undefined") return false;
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    return viewportHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
  }

  const peerName = peer?.name ?? (items ? `用户 ${userId.slice(0, 6)}` : "私信");
  const historyReady = items !== null;

  return (
    <>
      <TopBar title={peerName} showBack backHref="/messages">
        {peer?.handle ? (
          <details className="lm-v31-chat-menu">
            <summary className="lm-icon-btn" aria-label="会话选项"><IconMore size={20} /></summary>
            <Link className="lm-list-item" href={`/u/${peer.handle}`}>查看对方主页</Link>
          </details>
        ) : null}
      </TopBar>
      <div className="lm-page lm-task lm-v31-chat" style={{ "--lm-chat-composer-height": `${composerHeight}px` } as CSSProperties}>
        <div className="lm-msg-pane">
        {offline && historyReady ? <p className="lm-meta lm-v31-task-hint" role="status">网络已断开，正在显示最近加载的记录。</p> : null}

        {isSelf ? (
          <EmptyState text="不能和自己聊天——去其他玩家的主页点「私信」开启对话" />
        ) : !items ? (
          error ? (
            <ErrorBox desc={error} onRetry={() => setReloadTick((t) => t + 1)} />
          ) : (
            <SkeletonRows count={4} />
          )
        ) : (
          <>
            {hasMore ? (
              <Button
                variant="soft"
                size="sm"
                loading={loadingOlder}
                onClick={() => void loadOlder()}
                className="lm-v31-chat__older"
              >
                加载更早消息
              </Button>
            ) : null}
            {items.length === 0 ? (
              <EmptyState text="还没有消息——发送第一条私信开启对话" />
            ) : (
              items.map((m, index) => (
                <Fragment key={m.id}>
                  {showTime(previousMessage(items, index), m) ? (
                    <time className="lm-v31-chat-time" dateTime={m.created}>{chatTime(m.created)}</time>
                  ) : null}
                  <MessageBubble
                  key={m.id}
                  message={m}
                  mine={m.senderId === uid}
                  avatar={m.senderId === uid ? undefined : <Cover cover={peer?.avatar} height={36} artSize={16} />}
                  onHide={(id) => void handleHide(id)}
                  onReport={(id) => setReportTarget(id)}
                />
                </Fragment>
              ))
            )}
            <div ref={bottomRef} className="lm-v31-chat__end" aria-hidden />
          </>
        )}
        </div>

        {!isSelf && historyReady ? (
          <MessageInput onSubmit={handleSend} blocked={blocked} offline={offline} onUnblock={() => void handleUnblock()} onHeightChange={setComposerHeight}
            newMessages={newMessages} onGoLatest={() => {
              setNewMessages(false);
              bottomRef.current?.scrollIntoView({ block: "end" });
            }} />
        ) : null}
      </div>

      {/* 举报抽屉（模态单层：本组件唯一 Sheet）——message 无所属帖，postId 不传 */}
      <ReportSheet
        open={reportTarget !== null}
        onClose={() => setReportTarget(null)}
        targetKind="message"
        targetId={reportTarget ?? ""}
        targetLabel="私信"
      />
    </>
  );
}

function orderedMessages(items: PrivateMessageRow[]) {
  return [...items].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
}

function previousMessage(items: PrivateMessageRow[], index: number) {
  return index > 0 ? items[index - 1] : undefined;
}

function showTime(previous: PrivateMessageRow | undefined, current: PrivateMessageRow) {
  return !previous || Date.parse(current.created) - Date.parse(previous.created) >= 15 * 60_000;
}

function chatTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  const now = new Date();
  const time = date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  return date.toDateString() === now.toDateString()
    ? `今天 ${time}`
    : `${date.toLocaleDateString("zh-CN")} ${time}`;
}
