"use client";

/** /agent 吸底输入栏：自动长高、Enter 发送 / Shift+Enter 换行、2000 字上限、回答中可停止。 */
import { useEffect, useRef, useState } from "react";
import { IconArrowUp } from "@/components/ui/Icons";
import { useStickerPicker } from "@/components/ui/useStickerPicker";
import { useBackLayer } from "@/components/ui/useBackLayer";
import PersonalTools, { type Attachments } from "./PersonalTools";
import { memoryProposal } from "@/lib/agent/memory";
import { useAgentStore } from "./agentStore";

const MAX_LEN = 2000;

export default function AgentInput() {
  const streaming = useAgentStore((s) => s.streaming);
  const send = useAgentStore((s) => s.send);
  const stop = useAgentStore((s) => s.stop);
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachments>({});
  const [proposal, setProposal] = useState("");
  const prompt =
    text.trim() ||
    (attachments.image
      ? "请帮我识别图里的模型和版本。"
      : attachments.cabinet
        ? "帮我盘点一下我的展柜。"
        : "");
  const ref = useRef<HTMLTextAreaElement>(null);
  const picker = useStickerPicker(ref, setText, streaming);
  useBackLayer(picker.open, picker.close);

  /* 自动长高：空态 44，最高 120，超过内部滚动 */
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);

  const submit = () => {
    if (!prompt || streaming) return;
    picker.close();
    const preference = memoryProposal(prompt);
    if (preference && !attachments.image && !attachments.cabinet) {
      setProposal(preference);
      return;
    }
    void send(prompt, attachments);
    setAttachments({});
    setText("");
  };

  return (
    <div className="lm-agentcomposer">
      <div className="lm-agentcomposer__inner">
        {picker.panel}
        <PersonalTools
          value={attachments}
          change={setAttachments}
          proposal={proposal}
          cancelProposal={() => setProposal("")}
          accepted={() => setText("")}
          disabled={streaming}
        />
        <div className="lm-agentcomposer__box">
          <textarea
            ref={ref}
            className="lm-agentcomposer__input"
            rows={1}
            maxLength={MAX_LEN}
            value={text}
            placeholder={
              attachments.image || attachments.cabinet
                ? prompt
                : "问点模型相关的事…"
            }
            aria-label="向小乐提问"
            enterKeyHint="send"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                submit();
              }
            }}
          />
          {picker.button}
          {streaming ? (
            <button
              type="button"
              className="lm-agentcomposer__stop"
              onClick={stop}
            >
              停止
            </button>
          ) : (
            <button
              type="button"
              className="lm-agentcomposer__send"
              onClick={submit}
              disabled={!prompt}
              aria-label="发送"
            >
              <IconArrowUp size={18} strokeWidth={2.2} />
              发送
            </button>
          )}
        </div>
        <div className="lm-agentcomposer__meta">
          <span>
            {text.length > MAX_LEN - 200 ? `${text.length}/${MAX_LEN}` : ""}
          </span>
          <span>{attachments.image || attachments.cabinet ? "仅本次使用附件，本轮不联网" : "AI 也会出错，重要资料请核对"}</span>
        </div>
      </div>
    </div>
  );
}
