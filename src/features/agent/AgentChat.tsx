"use client";

/** /agent 对话页：会话流 + 工具卡片 + 历史弹层 + 桌宠开关。 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import { pb } from "@/lib/pocketbase";
import { useMascotStore } from "@/features/mascot/mascotStore";
import { useAgentStore } from "./agentStore";
import AgentInput from "./AgentInput";
import AgentMessage from "./AgentMessage";
import AgentWelcome from "./AgentWelcome";

export default function AgentChat() {
  const messages = useAgentStore((s) => s.messages);
  const streaming = useAgentStore((s) => s.streaming);
  const error = useAgentStore((s) => s.error);
  const conversations = useAgentStore((s) => s.conversations);
  const conversationId = useAgentStore((s) => s.conversationId);
  const histOpen = useAgentStore((s) => s.histOpen);
  const setHistOpen = useAgentStore((s) => s.setHistOpen);
  const refreshHistory = useAgentStore((s) => s.refreshHistory);
  const loadConversation = useAgentStore((s) => s.loadConversation);
  const deleteConversation = useAgentStore((s) => s.deleteConversation);
  const newChat = useAgentStore((s) => s.newChat);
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
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, streaming]);

  return (
    <>
      <TopBar />
      <div className="lm-page">
        <div className="lm-agent">
          <header className="lm-agent__head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="lm-agent__avatar" src="/mascot/avatar.webp" alt="" />
            <div>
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
                className="lm-btn lm-btn--sm"
                onClick={() => {
                  void refreshHistory();
                  setHistOpen(true);
                }}
              >
                历史
              </button>
              <button type="button" className="lm-btn lm-btn--sm" onClick={newChat}>
                新对话
              </button>
            </div>
          </header>

          {messages.length === 0 ? <AgentWelcome /> : (
            <div className="lm-agent__log">
              {messages.map((m) => (
                <AgentMessage key={m.id} msg={m} />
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
            <p className="lm-agent__histtitle">历史会话</p>
            {conversations.length === 0 ? (
              <p className="lm-agent__histempty">还没有历史会话</p>
            ) : (
              conversations.map((c) => (
                <div key={c.id} className="lm-agent__histrow">
                  <button
                    type="button"
                    className={c.id === conversationId ? "lm-agent__histitem lm-agent__histitem--active" : "lm-agent__histitem"}
                    onClick={() => void loadConversation(c.id)}
                  >
                    {c.title || "未命名会话"}
                  </button>
                  <button
                    type="button"
                    className="lm-agent__histdel"
                    aria-label={`删除会话 ${c.title}`}
                    onClick={() => void deleteConversation(c.id)}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </aside>
        </>
      ) : null}
    </>
  );
}