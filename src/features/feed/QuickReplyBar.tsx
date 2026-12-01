"use client";

/**
 * 吸底评论栏（2026-11-30 小红书语言改版）。
 * 收起态 = 灰胶囊「✎ 说点什么…」+ 右侧计数簇（❤ 喜欢 / ★ 收藏 / 💬 评论数）；
 * 点击胶囊展开输入面（textarea + 取消/字数/发送），Enter 发送、Shift+Enter 换行、
 * maxLength 500；有 replyTarget 时显示「回复 @x · 取消」（取消只清回复目标）。
 * 登出态显示登录引导行（保留计数簇）。
 * fixed bottom + safe-area + 软键盘变量（useKeyboardInset）；桌面 ≥960 限宽居中
 * （thread.css），与旧版同构只换语言。
 * 错误展示：onSubmit 返回错误文案（服务端敏感词 400 等）就地红字，不清文本。
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import {
  IconComment,
  IconEdit,
  IconHeart,
  IconSmile,
  IconStar,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { COMMENT_REACTIONS } from "@/lib/api";
import { useInteractions } from "@/lib/interactions";
import { formatCount } from "@/lib/utils";

/** 回复目标：parentId=父楼层 id（楼中楼分组键），replyToHandle=被回复者 handle */
export interface ReplyTarget {
  parentId: string;
  replyToHandle: string;
}

export default function QuickReplyBar({
  loggedOut,
  replyTarget,
  onClearTarget,
  onSubmit,
  postId,
  initialLikes,
  commentCount,
  onJumpComments,
  inputRequest,
  onHeightChange,
}: {
  loggedOut: boolean;
  replyTarget: ReplyTarget | null;
  onClearTarget: () => void;
  /** 返回 null=成功（栏自行清文本收起）；返回字符串=错误文案就地展示 */
  onSubmit: (text: string) => Promise<string | null>;
  postId: string;
  initialLikes: number;
  commentCount: number;
  onJumpComments: () => void;
  inputRequest: number;
  onHeightChange: (height: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /* 表情面板（移动端）：点选后插入光标处；桌面隐藏整个工具栏（保持原底栏） */
  const [emojiOpen, setEmojiOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const consumedInputRequest = useRef(0);

  useEffect(() => {
    if (!replyTarget && inputRequest === consumedInputRequest.current) return;
    consumedInputRequest.current = inputRequest;
    setOpen(true);
    inputRef.current?.focus();
  }, [replyTarget, inputRequest]);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => onHeightChange(bar.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [onHeightChange]);

  const insertEmoji = (emoji: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const next = (text.slice(0, start) + emoji + text.slice(end)).slice(0, 500);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      const caret = Math.min(500, start + emoji.length);
      el?.setSelectionRange(caret, caret);
    });
  };
  const { isLiked, isFavorited, toggleLike, toggleFavorite, likeCountOf } = useInteractions();
  const liked = isLiked(postId);
  const favorited = isFavorited(postId);
  const likes = likeCountOf(postId, initialLikes ?? 0);
  const toast = useToast();

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const err = await onSubmit(trimmed);
      if (err) {
        setError(err);
      } else {
        setText("");
        setOpen(false);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const onSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      void submit();
    }
  };

  const placeholder = replyTarget
    ? `回复 @${replyTarget.replyToHandle || "层主"}…`
    : "说点什么...";

  /* XHS 顺序：❤ 喜欢（带数字）→ ★ 收藏 → 💬 评论数；游客同样可见可点（本地优先） */
  const cluster = (
    <span className="lm-qreply__cluster">
      <button
        type="button"
        aria-pressed={liked}
        aria-label={liked ? "取消喜欢" : "喜欢"}
        onClick={() => {
          const next = toggleLike(postId);
          if (next) toast.show("已喜欢，可在「我的喜欢」中查看", "success");
        }}
      >
        <IconHeart size={20} filled={liked} /> {formatCount(likes)}
      </button>
      <button
        type="button"
        aria-pressed={favorited}
        aria-label={favorited ? "取消收藏" : "收藏"}
        onClick={() => {
          const next = toggleFavorite(postId);
          toast.show(next ? "已收藏，可在「我的收藏」中查看" : "已取消收藏", next ? "success" : "info");
        }}
      >
        <IconStar size={20} filled={favorited} />
      </button>
      <button type="button" aria-label={`${commentCount} 条评论`} onClick={onJumpComments}>
        <IconComment size={20} /> {formatCount(commentCount)}
      </button>
    </span>
  );

  return (
    <div className="lm-qreply" ref={barRef}>
      {loggedOut ? (
        <div className="lm-qreply__row">
          <p className="lm-qreply__login">
            <Link href={`/login?next=${encodeURIComponent(`/posts/${postId}`)}`}>
              登录
            </Link>{" "}
            后参与讨论
          </p>
          {cluster}
        </div>
      ) : !open ? (
        <div className="lm-qreply__row">
          <button type="button" className="lm-qreply__collapsed" onClick={() => setOpen(true)}>
            <IconEdit size={15} strokeWidth={2} />
            <span>
              {replyTarget ? (
                placeholder
              ) : (
                <>
                  {/* 两套语言各自的占位文案：移动端小红书「说点什么…」，桌面保持旧「回复楼主…」 */}
                  <span className="lm-only-mobile">说点什么...</span>
                  <span className="lm-only-desktop">回复楼主…</span>
                </>
              )}
            </span>
          </button>
          {cluster}
        </div>
      ) : (
        <form className="lm-qreply__form" onSubmit={onSubmitForm}>
          {replyTarget ? (
            <div className="lm-qreply__target">
              <span>回复 @{replyTarget.replyToHandle || "层主"}</span>
              <button type="button" onClick={onClearTarget} aria-label="取消回复目标">
                取消
              </button>
            </div>
          ) : null}
          <textarea
            ref={inputRef}
            className={`lm-qreply__input${error ? " lm-qreply__input--error" : ""}`}
            placeholder="说点什么..."
            value={text}
            readOnly={busy}
            rows={3}
            maxLength={500}
            aria-label="评论输入框"
            enterKeyHint="send"
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {error ? <span className="lm-field__error">{error}</span> : null}
          {/* 表情（仅移动端显示；桌面保持旧底栏） */}
          <div className="lm-qreply__tools">
            <button
              type="button"
              className="lm-qreply__tool"
              aria-label="表情"
              aria-expanded={emojiOpen}
              onClick={() => setEmojiOpen((v) => !v)}
            >
              <IconSmile size={20} />
            </button>
            {emojiOpen ? (
              <div className="lm-qreply__emojis" role="group" aria-label="选择表情">
                {COMMENT_REACTIONS.map((emoji) => (
                  <button key={emoji} type="button" onClick={() => insertEmoji(emoji)}>
                    {emoji}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div className="lm-qreply__foot">
            <button type="button" className="lm-qreply__cancel" onClick={() => setOpen(false)}>
              取消
            </button>
            <span className="lm-meta">{text.length}/500</span>
            <button
              type="submit"
              className="lm-btn lm-btn--primary lm-qreply__send"
              disabled={busy || !text.trim()}
            >
              {busy ? "发送中…" : "发送"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
