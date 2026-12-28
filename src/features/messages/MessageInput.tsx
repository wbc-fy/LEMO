"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { IconSend } from "@/components/ui/Icons";
import { useStickerPicker } from "@/components/ui/useStickerPicker";
import { useBackLayer } from "@/components/ui/useBackLayer";

interface MessageInputProps {
  onSubmit: (text: string) => Promise<string | null>;
  unavailable: string;
  blocked: boolean;
  blockBusy: boolean;
  onUnblock: () => void;
}

export default function MessageInput({ onSubmit, unavailable, blocked, blockBusy, onUnblock }: MessageInputProps) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const composing = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const change = (value: string) => { setText(value); setError(""); };
  const locked = Boolean(unavailable) || blocked || busy;
  const disabled = locked || !text.trim();
  const picker = useStickerPicker(input, change, locked);
  useBackLayer(picker.open && !blocked, picker.close);

  async function submit() {
    if (disabled || submitting.current || composing.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const reason = await onSubmit(text.trim());
      if (reason) setError(reason);
      else {
        setText("");
        picker.close();
      }
    } catch {
      setError("发送失败，请稍后重试");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || composing.current ||
        event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    void submit();
  };

  return (
    <div className="lm-msg-bar">
      {unavailable ? <p className="lm-msg-bar__notice" role="status">{unavailable}</p> : null}
      {blocked ? (
        <div className="lm-msg-bar__blocked">
          <span>你已将对方加入黑名单，无法发送私信</span>
          <button type="button" className="lm-btn lm-btn--secondary" disabled={blockBusy || Boolean(unavailable)}
            onClick={onUnblock}>解除拉黑</button>
        </div>
      ) : (
        <>
          {picker.panel}
          {error && !unavailable ? <p className="lm-field__error lm-msg-bar__notice" role="alert">{error}</p> : null}
          <div className="lm-msg-bar__row">
            <textarea ref={input} className="lm-input" rows={1} maxLength={500} placeholder="输入消息…"
              aria-label="私信输入框" enterKeyHint="send" readOnly={busy || Boolean(unavailable)} value={text}
              onChange={(event) => change(event.target.value)}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={() => { composing.current = false; }}
              onKeyDown={onKeyDown}
            />
            {text.length >= 450 ? <span className="lm-msg-bar__count lm-meta">{text.length}/500</span> : null}
            {picker.button}
            <button type="button" className="lm-icon-btn lm-msg-bar__send" disabled={disabled}
              aria-label={busy ? "发送中" : error ? "重试发送" : "发送"} aria-busy={busy || undefined}
              onClick={() => void submit()}>
              {busy ? "发送中…" : error ? "重试" : <IconSend size={22} aria-hidden />}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
