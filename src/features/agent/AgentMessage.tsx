"use client";

import type { UiMessage } from "./agentStore";
import AgentToolCard from "./AgentToolCard";

export default function AgentMessage({ msg }: { msg: UiMessage }) {
  if (msg.role === "user") {
    return (
      <div className="lm-agent__msg lm-agent__msg--user">
        <div className="lm-agent__bubble">{msg.content}</div>
      </div>
    );
  }
  return (
    <div className="lm-agent__msg">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lm-agent__msgavatar" src="/mascot/avatar.webp" alt="" />
      <div className="lm-agent__bubble">
        {msg.content || (msg.status === "streaming" ? "小乐正在思考…免费档高峰可能排队 30–50 秒" : "")}
        {msg.status === "aborted" ? <p className="lm-agent__cardnote">（已停止）</p> : null}
        {msg.tools.map((t, i) => (
          <AgentToolCard key={`${t.name}-${i}`} card={t} />
        ))}
      </div>
    </div>
  );
}