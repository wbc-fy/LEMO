"use client";

/**
 * 改件作品评论区（2026-12-03；排版对齐帖子详情页的评论区）。
 *
 * 语义：
 * - 复用 comments 集合，`targetType="mod_part"` 与帖子评论分流（迁移 1797100000）；
 *   postId 存改件记录 id（就是 /mod-parts/[id] 里的那一串）。
 * - 结构与帖子详情一致：`.lm-cmt` 容器 + `.lm-cmt__head`「共 N 条评论」+ 头像/名字/正文/时间的
 *   楼层项；不做楼中楼（改件评论先一层平铺）。
 * - 写评论要求登录（服务端 createRule 兜底，前端先给登录入口）；失败保留原文。
 *
 * 样式全部复用 thread.css 的 `.lm-cmt` 族与表单类，不新增 CSS。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import AvatarLink from "@/components/ui/AvatarLink";
import Button from "@/components/ui/Button";
import { useAuth } from "@/features/auth/useAuth";
import { addComment, getComments } from "@/lib/api";
import type { PostComment } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

export default function PartComments({ partId }: { partId: string }) {
  const { user, isLoggedIn } = useAuth();
  const [comments, setComments] = useState<PostComment[] | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getComments(partId, "mod_part").then((list) => {
      if (active) setComments(list);
    });
    return () => {
      active = false;
    };
  }, [partId]);

  const submit = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setError("");
    try {
      const created = await addComment({
        postId: partId,
        target: "mod_part",
        text: value,
        authorName: user?.name ?? "我",
        authorAvatar: user?.avatar,
      });
      setComments((prev) => [...(prev ?? []), created]);
      setText("");
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "发布失败，请重试");
    } finally {
      setSending(false);
    }
  };

  return (
    <section id="lm-comments" className="lm-cmt" aria-label="评论">
      {/* 楼层头：与帖子详情同款「共 N 条评论」 */}
      <div className="lm-cmt__head">
        <h2 className="lm-cmt__count">
          {comments === null ? "评论" : `共 ${comments.length} 条评论`}
        </h2>
      </div>

      {comments === null ? (
        <p className="lm-meta">评论加载中…</p>
      ) : comments.length === 0 ? (
        <p className="lm-meta">还没有评论，来说点什么。</p>
      ) : (
        <div className="lm-col" style={{ gap: 0 }}>
          {comments.map((c) => (
            <article key={c.id} className="lm-cmt__item">
              <AvatarLink
                handle={c.authorHandle}
                name={c.authorName}
                cover={c.authorAvatar}
                size={36}
                artSize={16}
              />
              <div className="lm-cmt__main">
                <div className="lm-cmt__namerow">
                  {c.authorHandle ? (
                    <Link href={`/u/${encodeURIComponent(c.authorHandle)}`} className="lm-cmt__author">
                      {c.authorName}
                    </Link>
                  ) : (
                    <span className="lm-cmt__author">{c.authorName}</span>
                  )}
                </div>
                <p className="lm-cmt__text">{c.text}</p>
                <div className="lm-cmt__meta">
                  <span suppressHydrationWarning>{timeAgo(c.time)}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {isLoggedIn ? (
        <div className="lm-col" style={{ gap: 8, marginTop: 16 }}>
          <textarea
            className="lm-qreply__input"
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            placeholder="说说你对这件改件的看法…"
            aria-label="写评论"
          />
          {error ? <p className="lm-meta" role="alert">{error}</p> : null}
          <Button block loading={sending} disabled={!text.trim()} onClick={() => void submit()}>
            发布评论
          </Button>
        </div>
      ) : (
        <p className="lm-meta" style={{ marginTop: 16 }}>
          登录后可以评论。
          <Link href="/login" className="lm-link">去登录</Link>
        </p>
      )}
    </section>
  );
}
