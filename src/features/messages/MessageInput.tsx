"use client";

/**
 * 私信吸底输入栏（批次12）—— QuickReplyBar 同构平移：fixed bottom + safe-area +
 * 桌面 ≥960px 限宽居中（messages.css .lm-msg-bar）。Enter 发送 / Shift+Enter 换行 /
 * maxLength 500 + 字数计数——服务端 text max:500 是唯一硬防线（迁移 1792960000），
 * 前后端两处同步纪律。
 * 错误就地红字（onSubmit 返回字符串=服务端 400 中文文案：敏感词「内容包含违规词…」/
 * 拉黑「对方拒收你的私信.」——⚠️ PB 给 message 自动补尾点，展示原样即可），
 * 输入保留供修改重试；返回 null=成功，栏自行清文本。
 * blocked 态（我拉黑了对方）：输入区替换为提示行 + 行内解除按钮（ChatPane 语义）。
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { IconArrowUp } from "@/components/ui/Icons";

interface MessageInputProps {
  /** 返回 null=成功（清文本）；返回字符串=错误文案就地展示（QuickReplyBar 契约同款） */
  onSubmit: (text: string) => Promise<string | null>;
  /** 我拉黑了对方 → 置灰不可发（被对方拉黑不预展示，发送时 400 诚实告知） */
  blocked?: boolean;
  offline?: boolean;
  onUnblock?: () => void;
  onHeightChange: (height: number) => void;
  newMessages?: boolean;
  onGoLatest?: () => void;
}

export default function MessageInput({ onSubmit, blocked = false, offline = false, onUnblock, onHeightChange, newMessages, onGoLatest }: MessageInputProps) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const barRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => onHeightChange(bar.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [onHeightChange]);

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || busyRef.current || offline) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const err = await onSubmit(trimmed);
      if (err) setError(err);
      else setText("");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <div className="lm-msg-bar" ref={barRef}>
      {newMessages ? (
        <button type="button" className="lm-btn lm-btn--soft lm-v31-chat__latest" onClick={onGoLatest}>有新消息</button>
      ) : null}
      {blocked ? (
        <div className="lm-msg-bar__blocked">
          <span>你已将对方加入黑名单，无法发送私信</span>
          {onUnblock ? (
            <button type="button" className="lm-btn lm-btn--secondary lm-btn--sm" onClick={onUnblock}>
              解除拉黑
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {error ? <span className="lm-field__error" role="alert">{error}</span> : null}
          <div className="lm-msg-bar__row">
            <textarea
              className="lm-input"
              rows={1}
              maxLength={500}
              placeholder={offline ? "离线，暂无法发送" : "输入消息…"}
              aria-label="私信输入框"
              enterKeyHint="send"
              value={text}
              readOnly={busy}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <span className="lm-meta lm-v31-chat__count" hidden={text.length < 450}>
              {text.length}/500
            </span>
            <button
              type="button"
              className="lm-icon-btn lm-v31-chat__send"
              aria-label={busy ? "发送中" : "发送"}
              disabled={busy || offline || !text.trim()}
              aria-busy={busy || undefined}
              onClick={() => void submit()}
            >
              <IconArrowUp size={22} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
