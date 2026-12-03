"use client";

/**
 * 吸底评论栏（2026-12-03 移动端小红书排版对齐）。
 *
 * 收起态 = 灰胶囊「✎ 说点什么...」+ 右侧计数簇（❤ 喜欢 / ★ 收藏 / 💬 评论数），
 * 与小红书笔记底栏同构；点胶囊展开输入面板。
 *
 * 展开态（移动端）= 白色顶部圆角面板：多行输入（placeholder「有话要说，快来评论」）
 * → 工具行（语音 / 图片 / @ / 表情 / 更多 + 粉色发送）→ 快捷表情条。
 * 这些入口的前端先落地，后端能力未就绪的按钮统一给「即将上线」提示并登记在
 * docs/planning/TODO.md「评论区续作」；@ 与表情是纯前端能力，已可直接用。
 *
 * 桌面 ≥960：保留旧版底栏与输入面（textarea + 取消/字数/发送），工具行与表情条
 * 由 CSS 隐藏，避免串到 B 站语言。
 *
 * 错误展示：onSubmit 返回错误文案（服务端敏感词 400 等）就地红字，不清文本。
 * 键盘：fixed bottom + safe-area + `--lemo-keyboard-inset`（useKeyboardInset 在
 * MainShell 常驻写入）。
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import {
  IconAt,
  IconComment,
  IconEdit,
  IconHeart,
  IconImage,
  IconMic,
  IconPlus,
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
}

/** 快捷表情条（移动端展开面板；纯 Unicode，后端表情白名单落地后可直接复用） */
const QUICK_EMOJIS = ["😋", "😂", "😢", "😭", "😘", "🥰", "🐶"];

export default function QuickReplyBar({
  loggedOut,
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
  loggedOut: boolean;
  /** 输入面板展开态（与评论区顶部「有话要说」卡共用） */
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
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** 收藏数增量：只累计本次会话的切换，避免把「本地已收藏」重复加进服务端基线 */
  const [favDelta, setFavDelta] = useState(0);
  /** 输入面占位文案两套语言：移动小红书「有话要说，快来评论」/ 桌面旧「说点什么...」 */
  const [mobileUi, setMobileUi] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const toast = useToast();

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 959px)");
    const sync = () => setMobileUi(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const insertText = (value: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const next = (text.slice(0, start) + value + text.slice(end)).slice(0, 500);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      const caret = Math.min(500, start + value.length);
      el?.setSelectionRange(caret, caret);
    });
  };

  const { isLiked, isFavorited, toggleLike, toggleFavorite, likeCountOf } = useInteractions();
  const liked = isLiked(postId);
  const favorited = isFavorited(postId);
  const likes = likeCountOf(postId, initialLikes ?? 0);
  const favorites = Math.max(0, (initialFavorites ?? 0) + favDelta);

  /* 面板打开：聚焦输入；点面板外/Escape 收起（移动端软键盘也可用系统收起键） */
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (el?.closest(".lm-qreply") || el?.closest(".lm-cmt__prompt")) return;
      onOpenChange(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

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
        onOpenChange(false);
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
        <IconHeart size={22} filled={liked} /> {formatCount(likes)}
      </button>
      <button
        type="button"
        aria-pressed={favorited}
        aria-label={favorited ? "取消收藏" : "收藏"}
        onClick={() => {
          const next = toggleFavorite(postId);
          setFavDelta((d) => d + (next ? 1 : -1));
          toast.show(
            next ? "已收藏，可在「我的收藏」中查看" : "已取消收藏",
            next ? "success" : "info"
          );
        }}
      >
        <IconStar size={22} filled={favorited} />
        {favorites > 0 ? <span>{formatCount(favorites)}</span> : null}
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
          <p className="lm-qreply__login">
            <Link href="/login" style={{ color: "var(--lemo-primary)" }}>
              登录
            </Link>{" "}
            后参与讨论
          </p>
          {cluster}
        </div>
      ) : !open ? (
        <div className="lm-qreply__row">
          <button type="button" className="lm-qreply__collapsed" onClick={() => onOpenChange(true)}>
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
              <span>回复 {targetLabel}</span>
              <button type="button" onClick={onClearTarget} aria-label="取消回复目标">
                取消
              </button>
            </div>
          ) : null}
          <textarea
            ref={inputRef}
            className={`lm-qreply__input${error ? " lm-qreply__input--error" : ""}`}
            placeholder={mobileUi ? "有话要说，快来评论" : "说点什么..."}
            value={text}
            rows={2}
            maxLength={500}
            aria-label="评论输入框"
            enterKeyHint="send"
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {error ? <span className="lm-field__error">{error}</span> : null}

          {/* 移动端工具行：语音 / 图片 / @ / 表情 / 更多 + 发送 */}
          <div className="lm-qreply__tools">
            <button
              type="button"
              className="lm-qreply__tool"
              aria-label="语音评论"
              title="语音评论即将上线"
              onClick={() => toast.show("语音评论即将上线", "info")}
            >
              <IconMic size={22} />
            </button>
            <button
              type="button"
              className="lm-qreply__tool"
              aria-label="图片评论"
              title="图片评论即将上线"
              onClick={() => toast.show("图片评论即将上线", "info")}
            >
              <IconImage size={22} />
            </button>
            <button
              type="button"
              className="lm-qreply__tool"
              aria-label="提及用户"
              title="提及用户"
              onClick={() => insertText("@")}
            >
              <IconAt size={22} />
            </button>
            <button
              type="button"
              className="lm-qreply__tool"
              aria-label="表情"
              onClick={() => insertText(QUICK_EMOJIS[0])}
            >
              <IconSmile size={22} />
            </button>
            <button
              type="button"
              className="lm-qreply__tool"
              aria-label="更多"
              title="更多评论功能即将上线"
              onClick={() => toast.show("更多评论功能即将上线", "info")}
            >
              <IconPlus size={22} />
            </button>
            <button
              type="submit"
              className="lm-qreply__send"
              disabled={busy || !text.trim()}
            >
              {busy ? "发送中…" : "发送"}
            </button>
          </div>

          {/* 移动端快捷表情条（小红书输入面板同位置；点选插入光标处） */}
          <div className="lm-qreply__emojis" role="group" aria-label="快捷表情">
            {QUICK_EMOJIS.map((emoji) => (
              <button key={emoji} type="button" onClick={() => insertText(emoji)}>
                {emoji}
              </button>
            ))}
          </div>

          {/* 桌面端旧底栏：取消 / 字数 / 发送 */}
          <div className="lm-qreply__foot">
            <button type="button" className="lm-qreply__cancel" onClick={() => onOpenChange(false)}>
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
