"use client";

/**
 * 吸底快速回复栏（批次9 贴吧化：取代评论区旧内嵌表单）。
 * 收起态单行「回复楼主…」伪输入框（贴吧贴页语义），点击展开 textarea；
 * 有 replyTarget 时显示「回复 @x · 取消」（取消只清回复目标，不清已输文本）。
 * Enter 发送 / Shift+Enter 换行 / maxLength 500（与旧表单同款约束平移）。
 * 登出态显示登录引导行（旧 CommentSection 登出文案平移）。
 * fixed bottom + safe-area（移动端home条）；桌面 ≥960px 限宽居中（thread.css）。
 * 错误展示：onSubmit 返回错误文案（服务端敏感词 400 等）就地红字，不清文本。
 */
import { useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { IconComment, IconHeart, IconStar } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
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
}: {
  loggedOut: boolean;
  replyTarget: ReplyTarget | null;
  onClearTarget: () => void;
  /** 返回 null=成功（栏自行清文本收起）；返回字符串=错误文案就地展示 */
  onSubmit: (text: string) => Promise<string | null>;
  /** B站底栏计数簇（2026-11-24）：评论数跳转 + 收藏 + 喜欢（PostActions 平移） */
  postId: string;
  initialLikes: number;
  commentCount: number;
  onJumpComments: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { isLiked, isFavorited, toggleLike, toggleFavorite, likeCountOf } = useInteractions();
  const liked = isLiked(postId);
  const favorited = isFavorited(postId);
  const likes = likeCountOf(postId, initialLikes ?? 0);
  const toast = useToast();

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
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
      setBusy(false);
    }
  };

  const onSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  const placeholder = replyTarget
    ? `回复 @${replyTarget.replyToHandle || "层主"}…`
    : "回复楼主…";

  /* 计数簇常驻（游客也见计数/可本地点赞收藏——本地优先教义，PostActions 旧语义平移；
     B站参考图游客底栏也有计数）；登录引导与簇同行共存 */
  const cluster = (
    <span className="lm-qreply__cluster">
      <button type="button" aria-label={`${commentCount} 条评论`} onClick={onJumpComments}>
        <IconComment size={20} /> {formatCount(commentCount)}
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
    </span>
  );

  return (
    <div className="lm-qreply">
      {loggedOut ? (
        <div className="lm-qreply__row">
          <p className="lm-qreply__login">
            <Link href="/login" style={{ color: "var(--lemo-primary)", textDecoration: "underline" }}>
              登录
            </Link>{" "}
            后参与讨论
          </p>
          {cluster}
        </div>
      ) : !open ? (
        <div className="lm-qreply__row">
          <button type="button" className="lm-qreply__collapsed" onClick={() => setOpen(true)}>
            {placeholder}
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
            className={`lm-input${error ? " lm-input--error" : ""}`}
            placeholder="说说你的看法…"
            value={text}
            rows={2}
            maxLength={500}
            aria-label="快速回复输入框"
            enterKeyHint="send"
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {error ? <span className="lm-field__error">{error}</span> : null}
          <div className="lm-qreply__row">
            <span className="lm-meta">{text.length}/500</span>
            <button
              type="submit"
              className="lm-btn lm-btn--primary"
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
