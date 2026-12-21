"use client";

/** 吸底评论栏。按评论目标分别保留本页草稿，成功后仅清除已发送的内容。 */
import { canPublish } from "@/lib/phoneGate";
import { reactionFeedback } from "@/lib/experience";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import {
  IconAt,
  IconComment,
  IconEdit,
  IconHeart,
  IconSmile,
  IconStar,
} from "@/components/ui/Icons";
import { shouldSubmitOnEnter } from "@/lib/keyboard";
import { useToast } from "@/components/ui/Toast";
import { useInteractions } from "@/lib/interactions";
import { formatCount } from "@/lib/utils";

/** 回复目标：parentId=父楼层 id（楼中楼分组键），replyToHandle=被回复者 handle */
export interface ReplyTarget {
  parentId: string;
  replyToHandle: string;
  /** 被回复者显示名（快照；handle 为空的老评论也能给出人话提示） */
  replyToName?: string;
  commentId: string;
  excerpt: string;
}

/** 输入框的快捷表情以文本方式插入，与评论上的表情回应分开 */
const QUICK_EMOJIS = ["😋", "😂", "😢", "😭", "😘", "🥰", "🐶"];

export default function QuickReplyBar({
  busy,
  loggedOut,
  embedded = false,
  open,
  onOpenChange,
  replyTarget,
  onClearTarget,
  onSubmit,
  postId,
  initialLikes,
  initialFavorites = 0,
  commentCount,
  onJumpComments,
}: {
  busy: boolean;
  loggedOut: boolean;
  /** 输入面板展开态（与评论区顶部「有话要说」卡共用） */
  embedded?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  replyTarget: ReplyTarget | null;
  onClearTarget: () => void;
  /** 返回 null=成功（栏自行清文本收起）；返回字符串=错误文案就地展示 */
  onSubmit: (text: string) => Promise<string | null>;
  postId: string;
  initialLikes: number;
  initialFavorites?: number;
  commentCount: number;
  onJumpComments: () => void;
}) {
  const [drafts, setDrafts] = useState<Map<string, string>>(() => new Map());
  const draftKey = replyTarget?.commentId ?? "";
  const text = drafts.get(draftKey) ?? "";
  const setText = (value: string) => setDrafts(previous => {
    const next = new Map(previous);
    if (value) next.set(draftKey, value);
    else next.delete(draftKey);
    return next;
  });
  const [emojis, setEmojis] = useState(false);
  const [error, setError] = useState("");
  /** 收藏数增量：只累计本次会话的切换，避免把「本地已收藏」重复加进服务端基线 */
  const [favDelta, setFavDelta] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const insertedCaret = useRef<number | null>(null);
  const toast = useToast();

  useEffect(() => {
    setError("");
    setEmojis(false);
  }, [draftKey]);

  const insertText = (value: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    if (text.length - (end - start) + value.length > 500) {
      setError("字数已达上限，请先删减内容");
      return;
    }
    setError("");
    const next = text.slice(0, start) + value + text.slice(end);
    insertedCaret.current = start + value.length;
    setText(next);
  };

  // 受控输入更新后立即恢复光标，避免下一帧改写用户刚刚选中的文本。
  useLayoutEffect(() => {
    const caret = insertedCaret.current;
    if (caret === null) return;
    insertedCaret.current = null;
    const input = inputRef.current;
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(caret, caret);
  }, [drafts]);

  const { isLiked, isFavorited, toggleLike, toggleFavorite, likeCountOf } = useInteractions();
  const liked = isLiked(postId);
  const favorited = isFavorited(postId);
  const likes = likeCountOf(postId, initialLikes ?? 0);
  const favorites = Math.max(0, (initialFavorites ?? 0) + favDelta);

  // 重新打开草稿时从末尾续写。切换表情面板不重置用户选区。
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!open || !input) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  }, [open, draftKey]);

  /* 面板打开：聚焦输入；点面板外/Escape 收起（移动端软键盘也可用系统收起键） */
  useEffect(() => {
    if (!open || busy) return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (el?.closest(".lm-qreply") || el?.closest(".lm-cmt__prompt")) return;
      onOpenChange(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      if (emojis) setEmojis(false);
      else onOpenChange(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange, busy, emojis]);

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setError("");
    const err = await onSubmit(trimmed);
    if (err) {
      setError(err);
    } else {
      setText("");
      setEmojis(false);
    }
  };

  const onSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (shouldSubmitOnEnter(e)) {
      e.preventDefault();
      void submit();
    }
  };

  const targetLabel = replyTarget
    ? replyTarget.replyToName ||
      (replyTarget.replyToHandle ? `@${replyTarget.replyToHandle}` : "层主")
    : "";
  const placeholder = replyTarget ? `回复 ${targetLabel}…` : "说点什么...";

  /* XHS 顺序：❤ 喜欢（带数字）→ ★ 收藏（带数字）→ 💬 评论数；游客同样可见可点 */
  // 模型和改件沿用页面原有操作栏，收起时保留各回复目标的草稿。
  if (embedded && (!open || loggedOut)) return null;
  const cluster = (
    <span className="lm-qreply__cluster">
      <button
        type="button"
        className="lm-qreply__like"
        aria-pressed={liked}
        aria-label={liked ? "取消喜欢" : "喜欢"}
        onClick={async (event) => {
          const target = event.currentTarget;
          if (!liked && !(await canPublish())) return;
          if (!target.isConnected) return;
          const next = toggleLike(postId);
          reactionFeedback(target, next);
          if (next) toast.show("已喜欢", "success");
          else toast.show("已取消喜欢", "info");
        }}
      >
        <IconHeart size={22} filled={liked} />
        <span className="lm-reaction-count">{formatCount(likes)}</span>
      </button>
      <button
        type="button"
        className="lm-favorite-toggle"
        aria-pressed={favorited}
        aria-label={favorited ? "取消收藏" : "收藏"}
        onClick={(event) => {
          const next = toggleFavorite(postId);
          reactionFeedback(event.currentTarget, next);
          setFavDelta((d) => d + (next ? 1 : -1));
          if (next) toast.show("已收藏", "success");
          else toast.show("已取消收藏", "info");
        }}
      >
        <IconStar size={22} filled={favorited} aria-hidden />
        <span className="lm-reaction-count">{favorites > 0 ? formatCount(favorites) : ""}</span>
      </button>
      <button type="button" aria-label={`${commentCount} 条评论`} onClick={onJumpComments}>
        <IconComment size={22} /> {formatCount(commentCount)}
      </button>
    </span>
  );

  return (
    <div className={`lm-qreply${open ? " lm-qreply--open" : ""}`}>
      {loggedOut ? (
        <div className="lm-qreply__row">
          <Link className="lm-qreply__collapsed lm-qreply__login" href={"/login?returnTo=" + encodeURIComponent("/posts/" + postId)}>
            <IconEdit size={16} aria-hidden />
            <span>登录评论</span>
          </Link>
          {cluster}
        </div>
      ) : !open ? (
        <div className="lm-qreply__row">
          <button type="button" className="lm-qreply__collapsed" onClick={() => onOpenChange(true)}>
            <IconEdit size={15} strokeWidth={2} />
            <span>{text ? "草稿 · " + text : placeholder}</span>
          </button>
          {cluster}
        </div>
      ) : (
        <form className="lm-qreply__form" onSubmit={onSubmitForm}>
          {replyTarget ? (
            <div className="lm-qreply__target">
              <span>回复 {targetLabel}<span className="lm-qreply__quote">{replyTarget.excerpt}</span></span>
              <button type="button" disabled={busy} onClick={onClearTarget} aria-label="取消回复目标">
                取消回复
              </button>
            </div>
          ) : null}
          <textarea
            ref={inputRef}
            className={`lm-qreply__input${error ? " lm-qreply__input--error" : ""}`}
            placeholder={placeholder}
            disabled={busy}
            value={text}
            rows={2}
            maxLength={500}
            aria-label="评论输入框"
            enterKeyHint="send"
            onChange={(e) => { setText(e.target.value); setError(""); }}
            onKeyDown={onKeyDown}
          />
          {error ? <span role="alert" className="lm-field__error">{error}</span> : null}

          <div className="lm-qreply__tools">
            <button type="button" className="lm-qreply__tool" aria-label="提及用户"
              disabled={busy} onClick={() => insertText("@")}>
              <IconAt size={21} />
            </button>
            <button type="button" className="lm-qreply__tool" aria-label="表情"
              disabled={busy} aria-expanded={emojis} onClick={() => setEmojis(v => !v)}>
              <IconSmile size={21} />
            </button>
            <span className="lm-meta">{text.length}/500</span>
            <button type="button" className="lm-qreply__cancel" disabled={busy} onClick={() => onOpenChange(false)}>
              收起
            </button>
            <button type="submit" className="lm-qreply__send" disabled={busy || !text.trim()}>
              {busy ? "发送中…" : "发送"}
            </button>
          </div>
          {emojis && (
            <div className="lm-qreply__emojis" role="group" aria-label="快捷表情">
              {QUICK_EMOJIS.map(emoji => (
                <button key={emoji} type="button" disabled={busy} onClick={() => insertText(emoji)}>
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </form>
      )}
    </div>
  );
}
