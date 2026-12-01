"use client";

import { useState } from "react";
import { useAgentStore } from "./agentStore";

export default function AgentInput() {
  const streaming = useAgentStore((s) => s.streaming);
  const send = useAgentStore((s) => s.send);
  const stop = useAgentStore((s) => s.stop);
  const [text, setText] = useState("");

  const submit = () => {
    if (!text.trim() || streaming) return;
    void send(text);
    setText("");
  };

  return (
    <div className="lm-agent__inputbar">
      <div className="lm-agent__inputrow">
        <textarea
          className="lm-agent__input"
          rows={1}
          value={text}
          placeholder="向小乐提问..."
          aria-label="向小乐提问"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {streaming ? (
          <button type="button" className="lm-btn lm-btn--sm" onClick={stop}>
            停止
          </button>
        ) : (
          <button type="button" className="lm-btn lm-btn--sm" onClick={submit} disabled={!text.trim()}>
            发送
          </button>
        )}
      </div>
      <p className="lm-agent__disclaimer">AI 回答可能存在错误，请核对实际模型资料。</p>
    </div>
  );
}