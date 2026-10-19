"use client";

/**
 * 帖子评论区（批次3：独立 comments 集合，评论解禁）。
 * 数据 = 内嵌 mock 评论（initialComments，旧演示内容）+ 独立集合评论（getComments），
 *   按 id 去重合并；挂载后拉取，SSR/首帧只渲染 initialComments（水合安全）。
 * realtime（批次4）= 挂载期订阅 comments 集合（filter postId）→ 他人新评论免刷新
 *   append（按 id 去重：本人评论已本地 append，广播回来跳过）；卸载解除订阅。
 * 身份 = useAuth 当前登录用户（作者名/头像）；登出态（远程无会话）显示"登录后评论"。
 * 权限 = 仅本人可删（c.authorId === user.id）；服务端 deleteRule 二次兜底（非本人 404）。
 * 举报（批次6③）= 与删除互斥位——非本人评论显示「举报」，ReportSheet → reports 集合
 *   （targetKind=comment、targetId=评论行 legacyId、postId=父帖；处置在 PB /_/ 后台）。
 */
import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { EmptyState } from "@/components/ui/States";
import { IconComment } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import ReportSheet from "@/features/feed/ReportSheet";
import { addComment, deleteComment, getComments, subscribeComments } from "@/lib/api";
import type { PostComment } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

export default function CommentSection({
  postId,
  initialComments,
}: {
  postId: string;
  initialComments: PostComment[];
}) {
  const { user, loggedOut } = useAuth();
  const [comments, setComments] = useState<PostComment[]>(initialComments ?? []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /* 批次6③：待举报评论 id（非空即打开 ReportSheet；同一时刻只有一个模态） */
  const [reportId, setReportId] = useState<string | null>(null);
  const toast = useToast();

  /* 挂载后拉独立集合评论，与内嵌 mock 评论合并去重（按 id） */
  useEffect(() => {
    let active = true;
    getComments(postId)
      .then((remote) => {
        if (!active) return;
        const seen = new Set<string>();
        const merged: PostComment[] = [];
        for (const c of [...(initialComments ?? []), ...remote]) {
          if (c?.id && !seen.has(c.id)) {
            seen.add(c.id);
            merged.push(c);
          }
        }
        setComments(merged);
      })
      .catch(() => {
        /* 拉取失败：保留内嵌评论 */
      });
    return () => {
      active = false;
    };
    // 仅在 postId 变化时重拉；initialComments 来自 RSC 稳定 props，无需入依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);

  /* realtime（批次4）：订阅本帖新评论 → 免刷新 append（仅远程模式生效，
     mock 模式 subscribeComments 返回 noop）；按 id 去重防本人评论重复出现 */
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | undefined;
    void subscribeComments(postId, (c) => {
      if (!active) return;
      setComments((prev) => (prev.some((x) => x.id === c.id) ? prev : [...prev, c]));
    }).then((fn) => {
      if (active) unsub = fn;
      else fn(); // 组件已卸载：立即解除，防订阅泄漏
    });
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [postId]);

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || busy || !user) return;
    setBusy(true);
    setError("");
    try {
      const created = await addComment({
        postId,
        text: trimmed,
        authorName: user.name,
        authorAvatar: user.avatar,
      });
      setComments((prev) => [...prev, created]);
      setText("");
      toast.show("评论已发布", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "评论失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };

  /* Enter 发送、Shift+Enter 换行 */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  const onDelete = async (commentId: string) => {
    if (!window.confirm("删除这条评论？")) return;
    const ok = await deleteComment(commentId);
    if (ok) {
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      toast.show("评论已删除", "info");
    } else {
      toast.show("删除失败：只能删除自己的评论", "error");
    }
  };

  return (
    <section className="lm-col" style={{ gap: 10 }}>
      <h2 className="lm-section-title">评论（{comments.length}）</h2>

      {comments.length ? (
        comments.map((c) => (
          <div key={c.id} className="lm-panel" style={{ padding: 12 }}>
            <div className="lm-row" style={{ gap: 10, alignItems: "flex-start" }}>
              {c.authorAvatar ? (
                <div style={{ width: 32, height: 32, borderRadius: "50%", overflow: "hidden", flex: "none" }}>
                  <Cover cover={c.authorAvatar} height={32} emojiSize={15} />
                </div>
              ) : null}
              <div className="lm-col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
                <div className="lm-row--between">
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{c.authorName}</span>
                  <span className="lm-meta">{timeAgo(c.time)}</span>
                </div>
                <p className="lm-muted" style={{ fontSize: 14, lineHeight: 1.6, wordBreak: "break-word" }}>
                  {c.text}
                </p>
              </div>
              {c.authorId && user && c.authorId === user.id ? (
                <button
                  type="button"
                  onClick={() => void onDelete(c.id)}
                  aria-label="删除评论"
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--lemo-text-muted)",
                    cursor: "pointer",
                    fontSize: 12,
                    padding: "2px 6px",
                    flex: "none",
                  }}
                >
                  删除
                </button>
              ) : (
                /* 批次6③：非本人评论 → 举报入口（与删除同位同样式，语义互斥） */
                <button
                  type="button"
                  onClick={() => setReportId(c.id)}
                  aria-label="举报评论"
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--lemo-text-muted)",
                    cursor: "pointer",
                    fontSize: 12,
                    padding: "2px 6px",
                    flex: "none",
                  }}
                >
                  举报
                </button>
              )}
            </div>
          </div>
        ))
      ) : (
        <EmptyState icon={<IconComment size={40} strokeWidth={1.5} />} text="还没有评论，来说说你的看法" />
      )}

      {loggedOut ? (
        <p className="lm-meta" style={{ textAlign: "center", padding: "8px 0" }}>
          <Link href="/login" style={{ color: "var(--lemo-primary)", textDecoration: "underline" }}>
            登录
          </Link>{" "}
          后发表评论
        </p>
      ) : (
        <form className="lm-col" style={{ gap: 6 }} onSubmit={onSubmit}>
          <textarea
            className={`lm-input${error ? " lm-input--error" : ""}`}
            placeholder="说说你的看法…（Enter 发送，Shift+Enter 换行）"
            value={text}
            rows={2}
            maxLength={500}
            aria-label="评论输入框"
            style={{ resize: "vertical" }}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {error ? <span className="lm-field__error">{error}</span> : null}
          <button
            type="submit"
            className="lm-btn lm-btn--primary"
            disabled={busy || !text.trim() || !user}
            style={{ alignSelf: "flex-end" }}
          >
            {busy ? "发布中…" : "发表评论"}
          </button>
        </form>
      )}

      {/* 举报抽屉（批次6③）：评论级举报，targetId=评论行 legacyId、postId=父帖 */}
      <ReportSheet
        open={Boolean(reportId)}
        onClose={() => setReportId(null)}
        targetKind="comment"
        targetId={reportId ?? ""}
        postId={postId}
        targetLabel="评论"
      />
    </section>
  );
}
