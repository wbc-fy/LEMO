"use client";

/** 对话消息：用户=右侧主色气泡；小乐=头像 + 白底气泡 + 工具卡 + 复制/重新生成。 */
import { useState } from "react";
import { copyText } from "@/lib/utils";
import AgentToolCard from "./AgentToolCard";
import { useAgentStore, type UiMessage } from "./agentStore";

export default function AgentMessage({ msg, canRegenerate }: { msg: UiMessage; canRegenerate?: boolean }) {
  const regenerate = useAgentStore((s) => s.regenerate);
  const streaming = useAgentStore((s) => s.streaming);
  const [copied, setCopied] = useState(false);

  if (msg.role === "user") {
    return (
      <div className="lm-agentmsg lm-agentmsg--user">
        <p className="lm-agentmsg__bubble lm-agentmsg__bubble--user">{msg.content}</p>
      </div>
    );
  }

  const isStreaming = msg.status === "streaming";
  const empty = !msg.content && msg.tools.length === 0;
  const failed = msg.status === "error";
  const aborted = msg.status === "aborted";

  return (
    <div className="lm-agentmsg">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lm-agentmsg__avatar" src="/mascot/avatar.webp" alt="" />
      <div className="lm-agentmsg__body">
        <div className="lm-agentmsg__bubble">
          {msg.content ? <p className="lm-agentmsg__text">{msg.content}</p> : null}
          {isStreaming && !msg.content ? (
            <span className="lm-agentmsg__typing" role="status" aria-label="小乐正在思考">
              <i />
              <i />
              <i />
            </span>
          ) : null}
          {isStreaming && msg.content ? <span className="lm-agentmsg__caret" aria-hidden /> : null}
          {msg.tools.length > 0 ? (
            <div className="lm-agentmsg__tools">
              {msg.tools.map((t, i) => (
                <AgentToolCard key={`${t.name}-${i}`} card={t} />
              ))}
            </div>
          ) : null}
          {aborted ? <p className="lm-agentmsg__note">已停止生成</p> : null}
          {failed ? <p className="lm-agentmsg__note">{empty ? "这次没答上来，点「重新生成」再试一次。" : "回答中断了，可以重新生成。"}</p> : null}
          {!isStreaming && !failed && !aborted && empty ? <p className="lm-agentmsg__note">这次没有回答，再试一次？</p> : null}
        </div>
        {!isStreaming && (!empty || failed) ? (
          <div className="lm-agentmsg__actions">
            {msg.content ? (
              <button
                type="button"
                className="lm-agentmsg__action"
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
            ) : null}
            {canRegenerate ? (
              <button type="button" className="lm-agentmsg__action" disabled={streaming} onClick={() => void regenerate()}>
                重新生成
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
