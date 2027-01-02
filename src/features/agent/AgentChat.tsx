"use client";

import { useBackLayer } from "@/components/ui/useBackLayer";

/**
 * /agent 对话页：独立全屏任务布局（整页 100dvh）。
 * 头部 + 养成状态固定，只有消息/欢迎区滚动；输入栏吸底并让出底部安全区与软键盘。
 * 视觉对齐全站：浅灰底 + 白卡 + 12px 圆角 + 红色主操作；粉色只保留在小乐形象。
 */
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef } from "react";
import { IconChevronLeft, IconHourglass, IconSpark } from "@/components/ui/Icons";
import { useMascotStore } from "@/features/mascot/mascotStore";
import { PHOTO_MARK, CABINET_MARK } from "@/lib/agent/memory";
import { ensureSession, pb } from "@/lib/pocketbase";
import { sessionAccess } from "@/lib/edition/access";
import { cn } from "@/lib/utils";
import { useAgentStore } from "./agentStore";
import AgentHistory from "./AgentHistory";
import AgentInput from "./AgentInput";
import AgentMessage from "./AgentMessage";
import AgentStateCard from "./AgentStateCard";
import AgentWelcome from "./AgentWelcome";

export default function AgentChat() {
  const conversationId = useAgentStore((s) => s.conversationId);
  const messages = useAgentStore((s) => s.messages);
  const streaming = useAgentStore((s) => s.streaming);
  const error = useAgentStore((s) => s.error);
  const state = useAgentStore((s) => s.state);
  const histOpen = useAgentStore((s) => s.histOpen);
  const setHistOpen = useAgentStore((s) => s.setHistOpen);
  useBackLayer(histOpen, () => setHistOpen(false));
  const refreshHistory = useAgentStore((s) => s.refreshHistory);
  const fetchState = useAgentStore((s) => s.fetchState);
  const dismissError = useAgentStore((s) => s.dismissError);
  const regenerate = useAgentStore((s) => s.regenerate);
  const mascotEnabled = useMascotStore((s) => s.enabled);
  const setMascotEnabled = useMascotStore((s) => s.setEnabled);

  const owner = useAgentStore(s => s.owner);
  const setOwner = useAgentStore(s => s.syncOwner);
  const authed = !!owner;
  const endRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const client = pb();
    const sync = () => setOwner(client.authStore.isValid ? client.authStore.record?.id ?? "" : "");
    const unsubscribe = client.authStore.onChange(sync, true);
    // 全屏页跳过 MainShell 的普通启动。直达或刷新时也要恢复已核验的双站会话。
    if (sessionAccess.verifyBothIdentities) void ensureSession().catch(() => {});
    return unsubscribe;
  }, [setOwner]);

  useEffect(() => {
    if (!authed) return;
    void refreshHistory();
    void fetchState();
  }, [authed, owner, refreshHistory, fetchState]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, streaming]);

  /* 抽屉：Escape 关闭 + 锁背景滚动 */
  useEffect(() => {
    if (!histOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setHistOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [histOpen, setHistOpen]);

  let lastAssistantId: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") {
      lastAssistantId = messages[i].id;
      break;
    }
  }
  let lastUser: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      lastUser = messages[i].content;
      break;
    }
  }

  const needsAttachment = lastUser?.startsWith(PHOTO_MARK) || lastUser?.startsWith(CABINET_MARK);
  const enabled = state?.enabled !== false;
  const mainRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const composer = mainRef.current?.querySelector<HTMLElement>(".lm-agentcomposer") ?? null;
    useMascotStore.setState({ composer });
    return () => useMascotStore.setState({ composer: null });
  }, [authed, enabled, owner, conversationId]);

  const statusText = streaming
    ? "正在想…"
    : !authed
      ? "登录后开始对话"
      : !enabled
        ? "对话通道暂未开放"
        : "在线 · 随时可以问";
  const statusOff = !authed || !enabled;

  return (
    <>
      <div className="lm-agentpage">
        <div className="lm-agentlayout">
          <AgentHistory variant="sidebar" />
          <main ref={mainRef} className="lm-agentmain">
            <header className="lm-agenthead">
              <Link href="/" className="lm-agenthead__back lm-only-mobile" aria-label="返回首页">
                <IconChevronLeft size={22} strokeWidth={2} />
              </Link>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="lm-agenthead__avatar" src="/mascot/avatar.webp" alt="" />
              <div className="lm-agenthead__id">
                <p className="lm-agenthead__name">
                  小乐
                  <span className="lm-agenthead__badge">模型助手</span>
                </p>
                <p className={cn("lm-agenthead__status", statusOff && "lm-agenthead__status--off")}>
                  <i className="lm-agenthead__dot" aria-hidden />
                  <span className="lm-agenthead__statustext">{statusText}</span>
                </p>
              </div>
              <div className="lm-agenthead__actions">
                <button
                  type="button"
                  className={cn("lm-agenthead__pet", !mascotEnabled && "lm-agenthead__pet--off")}
                  aria-label={mascotEnabled ? "收起桌宠" : "唤回桌宠"}
                  aria-pressed={mascotEnabled}
                  title="显示或收起小乐悬浮入口"
                  onClick={() => setMascotEnabled(!mascotEnabled)}
                >
                  <IconSpark size={16} strokeWidth={1.9} />
                  {/* 两态都是 4 字：开=收起桌宠（点击关闭）/ 关=唤回桌宠（点击开启），宽度不跳 */}
                  <span>{mascotEnabled ? "收起桌宠" : "唤回桌宠"}</span>
                </button>
                <button
                  type="button"
                  className="lm-agenthead__icon lm-only-mobile"
                  aria-label="历史会话"
                  onClick={() => {
                    void refreshHistory();
                    setHistOpen(true);
                  }}
                >
                  <IconHourglass size={18} strokeWidth={1.9} />
                </button>
                <Link href="/" className="lm-agenthead__exit lm-only-desktop">
                  退出
                </Link>
              </div>
            </header>

            <div className="lm-only-mobile lm-agentstatewrap">
              <AgentStateCard variant="inline" />
            </div>

            {/* 全屏任务布局：只有这里滚动，头部与输入栏由 flex 固定在上下两端 */}
            <div className="lm-agentbody">
              {messages.length === 0 ? (
                <AgentWelcome authed={authed} disabled={!enabled} />
              ) : (
                <div className="lm-agentlog">
                  {messages.map((m) => (
                    <AgentMessage key={m.id} msg={m} canRegenerate={!needsAttachment && m.id === lastAssistantId} />
                  ))}
                  <div ref={endRef} className="lm-agentlog__end" />
                </div>
              )}
            </div>

            {error ? (
              <div className="lm-agenterror" role="alert">
                <span className="lm-agenterror__text">{error}</span>
                <div className="lm-agenterror__acts">
                  {lastUser && !needsAttachment ? (
                    <button
                      type="button"
                      className="lm-btn lm-btn--sm lm-btn--secondary"
                      disabled={streaming}
                      onClick={() => void regenerate()}
                    >
                      重试
                    </button>
                  ) : null}
                  <button type="button" className="lm-btn lm-btn--sm lm-btn--ghost" onClick={dismissError}>
                    知道了
                  </button>
                </div>
              </div>
            ) : null}

            {authed ? (
              enabled ? (
                <AgentInput key={owner + ":" + (conversationId ?? "new")} />
              ) : (
                <div className="lm-agentcomposer">
                  <div className="lm-agentcomposer__inner">
                    <div className="lm-agentlogin">
                      <span className="lm-agentclosed">对话暂未开放，请稍后再来。</span>
                    </div>
                  </div>
                </div>
              )
            ) : (
              <div className="lm-agentcomposer">
                <div className="lm-agentcomposer__inner">
                  <div className="lm-agentlogin">
                    <Link className="lm-btn lm-btn--primary" href="/login">
                      登录后和小乐对话
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      {histOpen ? (
        <div className="lm-agentdrawer">
          <button
            type="button"
            className="lm-agentdrawer__mask"
            aria-label="关闭历史会话"
            onClick={() => setHistOpen(false)}
          />
          <aside className="lm-agentdrawer__panel" role="dialog" aria-modal="true" aria-label="历史会话">
            <AgentHistory variant="drawer" />
          </aside>
        </div>
      ) : null}
    </>
  );
}
