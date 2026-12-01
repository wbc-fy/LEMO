"use client";

/** /agent 对话页：DeepSeek 式历史侧栏/抽屉 + 养成状态卡 + 退出 + 消息操作。 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import { pb } from "@/lib/pocketbase";
import { useMascotStore } from "@/features/mascot/mascotStore";
import { useAgentStore } from "./agentStore";
import AgentHistory from "./AgentHistory";
import AgentInput from "./AgentInput";
import AgentMessage from "./AgentMessage";
import AgentStateCard from "./AgentStateCard";
import AgentWelcome from "./AgentWelcome";

export default function AgentChat() {
  const router = useRouter();
  const messages = useAgentStore((s) => s.messages);
  const streaming = useAgentStore((s) => s.streaming);
  const error = useAgentStore((s) => s.error);
  const histOpen = useAgentStore((s) => s.histOpen);
  const setHistOpen = useAgentStore((s) => s.setHistOpen);
  const refreshHistory = useAgentStore((s) => s.refreshHistory);
  const fetchState = useAgentStore((s) => s.fetchState);
  const dismissError = useAgentStore((s) => s.dismissError);
  const send = useAgentStore((s) => s.send);
  const mascotEnabled = useMascotStore((s) => s.enabled);
  const setMascotEnabled = useMascotStore((s) => s.setEnabled);

  const [authed, setAuthed] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const client = pb();
    setAuthed(client.authStore.isValid);
    return client.authStore.onChange(() => setAuthed(client.authStore.isValid));
  }, []);

  useEffect(() => {
    if (authed) {
      void refreshHistory();
      void fetchState();
    }
  }, [authed, refreshHistory, fetchState]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, streaming]);

  let lastAssistantId: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") { lastAssistantId = messages[i].id; break; }
  }

  return (
    <>
      <TopBar />
      <div className="lm-page lm-agent__page">
        <div className="lm-agent__layout">
          <AgentHistory variant="sidebar" />
          <div className="lm-agent">
            <header className="lm-agent__head">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="lm-agent__avatar" src="/mascot/avatar.webp" alt="" />
              <div className="lm-agent__headtitle">
                <p className="lm-agent__name">小乐</p>
                <p className="lm-agent__role">你的模型制作助手</p>
              </div>
              <div className="lm-agent__headactions">
                <button
                  type="button"
                  className="lm-btn lm-btn--sm"
                  role="switch"
                  aria-checked={mascotEnabled}
                  onClick={() => setMascotEnabled(!mascotEnabled)}
                >
                  桌宠{mascotEnabled ? "开" : "关"}
                </button>
                <button
                  type="button"
                  className="lm-btn lm-btn--sm lm-only-mobile"
                  onClick={() => {
                    void refreshHistory();
                    setHistOpen(true);
                  }}
                >
                  历史
                </button>
                <button type="button" className="lm-btn lm-btn--sm" onClick={() => router.push("/")}>
                  退出
                </button>
              </div>
            </header>

            <AgentStateCard />

            {messages.length === 0 ? <AgentWelcome /> : (
              <div className="lm-agent__log">
                {messages.map((m) => (
                  <AgentMessage key={m.id} msg={m} canRegenerate={m.id === lastAssistantId} />
                ))}
              </div>
            )}

            {error ? (
              <div className="lm-agent__error" role="alert">
                <span>{error}</span>
                <button type="button" className="lm-btn lm-btn--sm" onClick={dismissError}>
                  知道了
                </button>
                {messages.length > 0 && messages[messages.length - 1].role === "user" ? (
                  <button
                    type="button"
                    className="lm-btn lm-btn--sm"
                    onClick={() => void send(messages[messages.length - 1].content)}
                  >
                    重试
                  </button>
                ) : null}
              </div>
            ) : null}

            <div ref={endRef} />
          </div>
        </div>
      </div>
      {authed ? (
        <AgentInput />
      ) : (
        <div className="lm-agent__inputbar">
          <div className="lm-agent__inputrow">
            <Link className="lm-btn lm-agent__logincta" href="/login">
              登录后和小乐对话
            </Link>
            <Link className="lm-btn lm-btn--sm" href="/tools">
              工具箱
            </Link>
          </div>
          <p className="lm-agent__disclaimer">对话需登录；计算工具无需登录。</p>
        </div>
      )}

      {histOpen ? (
        <>
          <div className="lm-agent__histmask" onClick={() => setHistOpen(false)} />
          <aside className="lm-agent__hist" aria-label="历史会话">
            <AgentHistory variant="drawer" />
          </aside>
        </>
      ) : null}
    </>
  );
}