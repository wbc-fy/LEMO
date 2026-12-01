"use client";

import { useState } from "react";
import { useAgentStore, type UiMessage } from "./agentStore";
import AgentToolCard from "./AgentToolCard";

/** 复制（非安全上下文回落 execCommand） */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 回落 */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export default function AgentMessage({ msg, canRegenerate }: { msg: UiMessage; canRegenerate?: boolean }) {
  const regenerate = useAgentStore((s) => s.regenerate);
  const streaming = useAgentStore((s) => s.streaming);
  const [copied, setCopied] = useState(false);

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
      <div className="lm-agent__msgbody">
        <div className="lm-agent__bubble">
          {msg.content || (msg.status === "streaming" ? "小乐正在思考…免费档高峰可能排队 30–50 秒" : "")}
          {msg.status === "aborted" ? <p className="lm-agent__cardnote">（已停止）</p> : null}
          {msg.tools.map((t, i) => (
            <AgentToolCard key={`${t.name}-${i}`} card={t} />
          ))}
        </div>
        {msg.status !== "streaming" && msg.content ? (
          <div className="lm-agent__msgactions">
            <button
              type="button"
              className="lm-agent__msgact"
              onClick={() => {
                void copyText(msg.content).then((ok) => {
                  if (ok) {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  }
                });
              }}
            >
              {copied ? "已复制" : "复制"}
            </button>
            {canRegenerate ? (
              <button type="button" className="lm-agent__msgact" disabled={streaming} onClick={() => void regenerate()}>
                重新生成
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}