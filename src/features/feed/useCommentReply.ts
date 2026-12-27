"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { showUnsupported } from "@/features/mascot/unsupported";
import { addComment, type CommentTarget } from "@/lib/api/posts/comments";
import { domesticEdition } from "@/lib/config";
import type { DiscussionComment } from "@/lib/edition/discussion";
import type { PostComment, User } from "@/lib/types";
import type { ReplyTarget } from "./QuickReplyBar";

type Options = {
  postId: string;
  target: CommentTarget;
  user: Pick<User, "id" | "name" | "avatar" | "handle"> | null | undefined;
  loggedOut: boolean;
  comments: DiscussionComment[];
  onPublished: (created: PostComment, parent?: string) => void;
  onPending?: (created: DiscussionComment) => void;
};

export function useCommentReply({ postId, target, user, loggedOut, comments, onPublished, onPending }: Options) {
  const toast = useToast();
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const inflight = useRef<symbol | null>(null);
  const previousOwner = useRef(user?.id);

  useEffect(() => {
    // 首屏访客等待身份就绪时保留刚点开的输入框。已登录用户离开时清除上个账号的回复对象。
    if (previousOwner.current && previousOwner.current !== user?.id) {
      setReplyTarget(null);
      setComposerOpen(false);
      setSending(false);
    }
    previousOwner.current = user?.id;
    return () => { inflight.current = null; };
  }, [user?.id]);

  /** 回复按钮保留原文，未登录访客可以从底栏登录后返回。 */
  const requestComposer = (target: ReplyTarget | null = null) => {
    if (domesticEdition) return showUnsupported();
    if (inflight.current) return;
    if (loggedOut) {
      toast.show("登录后参与评论", "info");
      return;
    }
    setReplyTarget(target);
    setComposerOpen(true);
  };

  const submitReply = async (text: string): Promise<string | null> => {
    if (!user) return "登录后参与评论";
    const replied = replyTarget ? comments.find(c => c.id === replyTarget.commentId) : undefined;
    if (replyTarget && !replied) {
      return "这条评论已删除，请取消回复后重试";
    }
    if (inflight.current) return "正在提交评论";
    const ticket = Symbol();
    inflight.current = ticket;
    try {
      setSending(true);
      const created = await addComment({
        postId,
        target,
        text,
        authorName: user.name || user.handle,
        authorAvatar: user.avatar,
        parentId: replyTarget?.parentId ?? "",
        replyToHandle: replyTarget?.replyToHandle ?? "",
        replyToSubject: replied?.communityAuthor,
      });
      if (inflight.current !== ticket) return "账号已切换，请重新打开讨论";
      if (created.pendingReview) {
        onPending?.(created);
        toast.show("评论已提交审核，通过后公开", "success");
        setReplyTarget(null);
        setComposerOpen(false);
        return null;
      }
      onPublished(created, replyTarget?.parentId);
      setReplyTarget(null);
      setComposerOpen(false);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "评论失败，请稍后重试";
    } finally {
      if (inflight.current === ticket) {
        inflight.current = null;
        setSending(false);
      }
    }
  };

  return {
    composerOpen, setComposerOpen, replyTarget, clearTarget: () => setReplyTarget(null),
    sending, requestComposer, submitReply,
  };
}
