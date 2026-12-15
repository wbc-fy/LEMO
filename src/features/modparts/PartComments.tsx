"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import AvatarLink from "@/components/ui/AvatarLink";
import Button from "@/components/ui/Button";
import { ErrorBox } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { CommentActionsSheet, CommentMoreButton, useCommentLongPress } from "@/features/feed/CommentActions";
import ConfirmActionSheet from "@/components/ui/ConfirmActionSheet";
import ReportSheet from "@/features/feed/ReportSheet";
import { addComment, deleteComment, getCommentsPage, subscribeComments } from "@/lib/api/posts/comments";
import { shouldSubmitOnEnter } from "@/lib/keyboard";
import type { PostComment } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

type CommentUpdate = (comments: PostComment[]) => PostComment[];

function appendComment(comment: PostComment): CommentUpdate {
  return (list) => list.some((row) => row.id === comment.id) ? list : [...list, comment];
}

export default function PartComments({ partId, initialCount }: { partId: string; initialCount?: number }) {
  const { user, isLoggedIn } = useAuth();
  const toast = useToast();
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState<number | undefined>(initialCount);
  const [loadingMore, setLoadingMore] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [modId, setModId] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const actionTrigger = useRef<HTMLElement | null>(null);
  const sendingRef = useRef(false);
  const deleting = useRef(new Set<string>());
  const pendingUpdates = useRef<CommentUpdate[] | null>(null);

  const applyUpdate = useCallback((update: CommentUpdate) => {
    pendingUpdates.current?.push(update);
    setComments(update);
  }, []);

  useEffect(() => {
    let active = true;
    const updates: CommentUpdate[] = [];
    pendingUpdates.current = updates;
    setLoadStatus("loading");
    setPage(1);
    void getCommentsPage(partId, "mod_part", 1, 30).then((res) => {
      if (!active) return;
      pendingUpdates.current = null;
      // 请求期间到达的新增和删除应覆盖读取快照。
      setComments(updates.reduce((current, update) => update(current), res.items));
      setTotal(res.totalItems);
      setLoadStatus("ready");
    }, () => {
      if (!active) return;
      pendingUpdates.current = null;
      setLoadStatus("error");
    });
    return () => {
      active = false;
      pendingUpdates.current = null;
    };
  }, [partId, loadAttempt]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void subscribeComments(
      partId,
      (created) => {
        if (!active) return;
        setTotal((n) => (n ?? 0) + 1);
        applyUpdate(appendComment(created));
      },
      (rowId) => {
        if (!active) return;
        setTotal((n) => (n == null ? n : Math.max(0, n - 1)));
        applyUpdate((list) => list.filter((row) => row.rowId !== rowId));
      },
      "mod_part"
    ).then((stop) => {
      if (active) unsubscribe = stop;
      else stop();
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [partId, applyUpdate]);

  const submit = async () => {
    const value = text.trim();
    if (!isLoggedIn || !user || !value || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError("");
    try {
      const created = await addComment({
        postId: partId,
        target: "mod_part",
        text: value,
        authorName: user.name || user.handle,
        authorAvatar: user.avatar,
      });
      applyUpdate(appendComment(created));
      setTotal((n) => (n ?? 0) + 1);
      setText("");
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "发布失败，请重试");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const canDelete = (comment: PostComment) => Boolean(isLoggedIn && user && comment.authorId === user.id);
  const remove = async (comment: PostComment) => {
    if (!canDelete(comment) || deleting.current.has(comment.id)) return;
    deleting.current.add(comment.id);
    try {
      if (!await deleteComment(comment.id)) throw new Error("删除失败，请重试");
      applyUpdate((list) => list.filter((row) => row.id !== comment.id));
      setTotal((n) => (n == null ? n : Math.max(0, n - 1)));
      toast.show("评论已删除", "info");
    } catch {
      toast.show("删除失败，请重试", "error", () => setDeleteId(comment.id));
    } finally {
      deleting.current.delete(comment.id);
    }
  };

  const openActions = (id: string, trigger: HTMLElement | null) => {
    actionTrigger.current = trigger;
    setModId(id);
  };
  const focusActions = () => actionTrigger.current?.focus();
  const pressProps = useCommentLongPress(openActions);
  const modTarget = comments.find((comment) => comment.id === modId);
  const count = loadStatus === "ready" ? total : initialCount;
  const hasMore = loadStatus === "ready" && total != null && comments.length < total;

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await getCommentsPage(partId, "mod_part", page + 1, 30);
      setComments((list) => {
        const seen = new Set(list.map((row) => row.id));
        return [...list, ...res.items.filter((row) => !seen.has(row.id))];
      });
      setPage(res.page);
      setTotal(res.totalItems);
    } catch {
      toast.show("评论加载失败，请重试", "error", () => void loadMore());
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section id="lm-comments" className="lm-cmt" aria-label="评论">
      <div className="lm-cmt__head lm-cmt__head--part">
        <h2 className="lm-cmt__count">{count === undefined ? "评论" : `共 ${count} 条评论`}</h2>
      </div>

      {loadStatus === "loading" ? <p className="lm-meta" role="status">评论加载中…</p> : null}
      {loadStatus === "error" ? (
        <ErrorBox title="评论加载失败" onRetry={() => setLoadAttempt((attempt) => attempt + 1)} />
      ) : null}
      {loadStatus === "ready" && comments.length === 0 ? (
        <p className="lm-meta">还没有评论，来说点什么。</p>
      ) : null}

      {comments.length ? (
        <div className="lm-col" style={{ gap: 0 }}>
          {comments.map((comment) => (
            <article key={comment.id} className="lm-cmt__item">
              <AvatarLink
                handle={comment.authorHandle}
                name={comment.authorName}
                cover={comment.authorAvatar}
                size={36}
                artSize={16}
              />
              <div className="lm-cmt__main" {...pressProps(comment.id)}>
                <div className="lm-cmt__namerow">
                  {comment.authorHandle ? (
                    <Link href={`/u/${encodeURIComponent(comment.authorHandle)}`} className="lm-cmt__author">
                      {comment.authorName}
                    </Link>
                  ) : (
                    <span className="lm-cmt__author">{comment.authorName}</span>
                  )}
                </div>
                <p className="lm-cmt__text">{comment.text}</p>
                <div className="lm-cmt__meta">
                  <span suppressHydrationWarning>{timeAgo(comment.time)}</span>
                  <span className="lm-cmt__actions">
                    {canDelete(comment) ? (
                      <button type="button" aria-label="删除评论" onClick={() => setDeleteId(comment.id)}>删除</button>
                    ) : (
                      <button type="button" aria-label="举报评论" onClick={(event) => {
                        actionTrigger.current = event.currentTarget;
                        setReportId(comment.id);
                      }}>举报</button>
                    )}
                  </span>
                  <CommentMoreButton onOpen={(trigger) => openActions(comment.id, trigger)} />
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}
      {hasMore ? (
        <div className="lm-row" style={{ justifyContent: "center", marginTop: 8 }}>
          <Button size="sm" variant="soft" loading={loadingMore} onClick={() => void loadMore()}>
            加载更多评论（{comments.length}/{total}）
          </Button>
        </div>
      ) : null}

      {isLoggedIn ? (
        <form className="lm-col" style={{ gap: 8, marginTop: 16 }} onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}>
          <textarea
            className="lm-qreply__input"
            value={text}
            maxLength={500}
            disabled={sending}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (!shouldSubmitOnEnter(event)) return;
              event.preventDefault();
              void submit();
            }}
            placeholder="说说你对这件改件的看法…"
            aria-label="写评论"
          />
          {error ? <p className="lm-meta" role="alert">{error}</p> : null}
          <Button type="submit" block loading={sending} disabled={!text.trim()}>发布评论</Button>
        </form>
      ) : (
        <p className="lm-meta" style={{ marginTop: 16 }}>
          登录后可以评论。
          <Link href={`/login?returnTo=${encodeURIComponent(`/mod-parts/${partId}#lm-comments`)}`} className="lm-link">
            去登录
          </Link>
        </p>
      )}

      <CommentActionsSheet
        open={Boolean(modTarget)}
        canDelete={modTarget ? canDelete(modTarget) : false}
        onClose={() => setModId(null)}
        returnFocus={() => { if (!reportId) focusActions(); }}
        onAction={() => {
          if (!modTarget) return;
          setModId(null);
          if (canDelete(modTarget)) setDeleteId(modTarget.id);
          else setReportId(modTarget.id);
        }}
      />
      <ConfirmActionSheet open={Boolean(deleteId)} title="删除评论？"
        message="这条评论删除后无法恢复。" action="确认删除"
        onClose={() => setDeleteId(null)}
        onConfirm={() => {
          const target = comments.find(c => c.id === deleteId);
          setDeleteId(null);
          if (target) void remove(target);
        }} />
      <ReportSheet
        open={Boolean(reportId)}
        onClose={() => setReportId(null)}
        returnFocus={focusActions}
        targetKind="comment"
        targetId={reportId ?? ""}
        postId={partId}
        targetLabel="评论"
      />
    </section>
  );
}
