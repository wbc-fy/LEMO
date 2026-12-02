"use client";

/**
 * 改件作品评论区（2026-12-03，站长令：改件页要有评论区）。
 *
 * 语义：
 * - 复用 comments 集合，用 `targetType="mod_part"` 与帖子评论分流（迁移 1797100000）；
 *   postId 存改件记录 id（就是 /mod-parts/[id] 里的那一串）。
 * - 只在改件详情页出现；写评论要求登录（服务端 createRule 兜底，前端先给登录入口）。
 * - 不做楼中楼：改件评论先做一层平铺，回复走帖子那种楼层复杂度没收益。
 *
 * 样式全部复用 thread.css 的 `.lm-cmt` 族与 forms 的输入框类，不新增 CSS。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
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
    <section id="lm-comments" className="lm-panel lm-moddetail__panel lm-cmt" aria-label="作品评论">
      <div className="lm-moddetail__head">
        <h2 className="lm-section-title">
          评论{comments && comments.length > 0 ? ` · ${comments.length}` : ""}
        </h2>
      </div>

      <div className="lm-moddetail__body">
        {comments === null ? (
          <p className="lm-meta">评论加载中…</p>
        ) : comments.length === 0 ? (
          <p className="lm-meta">还没有评论，来说点什么。</p>
        ) : (
          <div className="lm-col" style={{ gap: 12 }}>
            {comments.map((c) => (
              <article key={c.id} className="lm-cmt__item">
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
                  <div className="lm-cmt__meta">{timeAgo(c.time)}</div>
                </div>
              </article>
            ))}
          </div>
        )}

        {isLoggedIn ? (
          <div className="lm-col" style={{ gap: 8, marginTop: 12 }}>
            <textarea
              className="lm-qreply__input"
              value={text}
              maxLength={500}
              onChange={(e) => setText(e.target.value)}
              placeholder="说说你对这件改件的看法…"
              aria-label="写评论"
            />
            {error ? (
              <p className="lm-meta" role="alert">{error}</p>
            ) : null}
            <Button block loading={sending} disabled={!text.trim()} onClick={() => void submit()}>
              发布评论
            </Button>
          </div>
        ) : (
          <p className="lm-meta" style={{ marginTop: 12 }}>
            登录后可以评论。
            <Link href="/login" className="lm-link">去登录</Link>
          </p>
        )}
      </div>
    </section>
  );
}
