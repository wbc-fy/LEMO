"use client";

/** /agent 吸底输入栏：自动长高、Enter 发送 / Shift+Enter 换行、2000 字上限、回答中可停止。 */
import { useEffect, useRef, useState } from "react";
import { IconArrowUp } from "@/components/ui/Icons";
import { useAgentStore } from "./agentStore";

const MAX_LEN = 2000;

export default function AgentInput() {
  const streaming = useAgentStore((s) => s.streaming);
  const send = useAgentStore((s) => s.send);
  const stop = useAgentStore((s) => s.stop);
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  /* 自动长高：空态 44，最高 120，超过内部滚动 */
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);

  const submit = () => {
    if (!text.trim() || streaming) return;
    void send(text);
    setText("");
  };

  return (
    <div className="lm-agentcomposer">
      <div className="lm-agentcomposer__inner">
        <div className="lm-agentcomposer__box">
          <textarea
            ref={ref}
            className="lm-agentcomposer__input"
            rows={1}
            maxLength={MAX_LEN}
            value={text}
            placeholder="问点模型相关的事…"
            aria-label="向小乐提问"
            enterKeyHint="send"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          {streaming ? (
            <button type="button" className="lm-agentcomposer__stop" onClick={stop}>
              停止
            </button>
          ) : (
            <button
              type="button"
              className="lm-agentcomposer__send"
              onClick={submit}
              disabled={!text.trim()}
              aria-label="发送"
            >
              <IconArrowUp size={18} strokeWidth={2.2} />
              发送
            </button>
          )}
        </div>
        <div className="lm-agentcomposer__meta">
          <span>{text.length > MAX_LEN - 200 ? `${text.length}/${MAX_LEN}` : ""}</span>
          <span>AI 也会出错，重要资料请核对</span>
        </div>
      </div>
    </div>
  );
}
