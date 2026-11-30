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
import { useCallback, useEffect, useRef, useState } from "react";
import Cover from "@/components/ui/Cover";
import Button from "@/components/ui/Button";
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
  const { user, loggedOut, ready } = useAuth();
  const uid = user?.id ?? null;
  const toast = useToast();
  const isSelf = Boolean(uid) && userId === uid;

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

  const bottomRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(false);
  /* 首屏只在第一次拿到消息时滚到底；之后「加载更早」的 prepend 不能抢滚动位 */
  const initialScrollRef = useRef(false);
  /* B5：重发复用同 token（超时重发/失败重试只产生一条）；成功一次才换新 */
  const pendingTokenRef = useRef("");
  /* B5：首屏最后一行 = 重连补拉游标初值（load 完成后重订阅带上） */
  const [cursor0, setCursor0] = useState<{ created: string; id: string } | null>(null);

  /* 首屏：对端资料 + 第一页消息 + 我的拉黑态（三查并行）→ 置已读 */
  useEffect(() => {
    if (!uid || isSelf) {
      setItems(null);
      return;
    }
    let alive = true;
    setItems(null);
    setError("");
    setPage(1);
    Promise.all([getPeerProfile(userId), getMessages(userId, { page: 1 }), getMyBlockOn(userId)])
      .then(([p, res, blk]) => {
        if (!alive) return;
        setPeer(p);
        const chrono = [...res.items].reverse();
        setItems(chrono);
        const last = chrono[chrono.length - 1];
        setCursor0(last ? { created: last.created, id: last.id } : null);
        setHasMore(res.hasMore);
        setBlocked(blk);
        // 加速道：进页即把「我收到的」未读全部置位（失败静默，权威道在 Badge 重挂载）
        void markMessagesRead(userId);
      })
      .catch(() => {
        // 三个查询函数内部各自 catch 不抛，此处仅双保险
        if (alive) setError("聊天记录加载失败");
      });
    return () => {
      alive = false;
    };
  }, [uid, userId, isSelf, reloadTick]);

  /* realtime：宽订阅窄判断（位判断已在 messages.ts 收口），new append / hidden 移除 */
  useEffect(() => {
    if (!uid || isSelf) return;
    let active = true;
    let unsub: (() => void) | undefined;
    subscribeMessages(userId, (evt) => {
      if (!active) return;
      if (evt.action === "new") {
        if (evt.message.recipientId === uid && nearBottom()) autoScrollRef.current = true;
        setItems((prev) => {
          if (!prev) return prev;
          if (prev.some((m) => m.id === evt.message.id)) return prev; // 去重（自己发的已本地 append）
          return [...prev, evt.message];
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
  }, [uid, userId, isSelf, cursor0]);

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
    const onResize = () => {
      if (nearBottom()) bottomRef.current?.scrollIntoView({ block: "end" });
    };
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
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
      const next = await getMessages(userId, { page: page + 1 });
      setItems((prev) => {
        const seen = new Set((prev ?? []).map((m) => m.id));
        const older = [...next.items].reverse().filter((m) => !seen.has(m.id));
        return [...older, ...(prev ?? [])];
      });
      setPage(next.page);
      setHasMore(next.hasMore);
      requestAnimationFrame(() => {
        window.scrollTo(0, prevScrollY + (document.documentElement.scrollHeight - prevHeight));
      });
    } finally {
      setLoadingOlder(false);
    }
  }, [userId, page, loadingOlder]);

  /** 发送（MessageInput 契约：null=成功清文本；字符串=就地红字，输入保留） */
  const handleSend = useCallback(
    async (text: string): Promise<string | null> => {
      try {
        if (!pendingTokenRef.current) pendingTokenRef.current = newMessageToken();
        const row = await sendMessage(userId, text, pendingTokenRef.current);
        pendingTokenRef.current = ""; // 成功落地：下一条消息换新 token
        autoScrollRef.current = true; // 自己发的强制滚底
        setItems((prev) => (prev?.some((m) => m.id === row.id) ? prev : [...(prev ?? []), row]));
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

  const peerName = peer?.name ?? `用户 ${userId.slice(0, 6)}`;

  return (
    <>
      <div className="lm-msg-pane">
        {/* 对端资料头：点击名字进公开主页（isSelf/登出态不渲染——下方分支各有引导） */}
        {!isSelf && peer ? (
          <Link
            href={peer.handle ? `/u/${peer.handle}` : "#"}
            className="lm-panel lm-row"
            style={{ gap: 10, padding: "10px 14px", alignItems: "center", textDecoration: "none", color: "inherit" }}
            aria-label={`查看 ${peerName} 的主页`}
          >
            <span style={{ width: 40, height: 40, borderRadius: "50%", overflow: "hidden", flex: "none" }} aria-hidden>
              <Cover cover={peer.avatar} height={40} artSize={18} />
            </span>
            <span className="lm-col" style={{ gap: 1, minWidth: 0 }}>
              <b style={{ fontSize: 15 }} className="lm-ellipsis-1">{peerName}</b>
              {peer.handle ? <span className="lm-meta">LEMO号：{peer.handle}</span> : null}
            </span>
          </Link>
        ) : null}

        {isSelf ? (
          <EmptyState text="不能和自己聊天——去其他玩家的主页点「私信」开启对话" />
        ) : loggedOut ? (
          <LoginPrompt title="登录后使用私信" />
        ) : !ready || !items ? (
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
                style={{ alignSelf: "center" }}
              >
                加载更早消息
              </Button>
            ) : null}
            {items.length === 0 ? (
              <EmptyState text="还没有消息——发送第一条私信开启对话" />
            ) : (
              items.map((m) => (
                <MessageBubble
                  key={m.id}
                  message={m}
                  mine={m.senderId === uid}
                  onHide={(id) => void handleHide(id)}
                  onReport={(id) => setReportTarget(id)}
                />
              ))
            )}
            <div ref={bottomRef} aria-hidden />
          </>
        )}
      </div>

      {/* 吸底输入栏：登录且非 isSelf 才渲染（全屏路由已隐藏 BottomNav，config "/messages/"） */}
      {!isSelf && !loggedOut && ready ? (
        <MessageInput onSubmit={handleSend} blocked={blocked} onUnblock={() => void handleUnblock()} />
      ) : null}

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
