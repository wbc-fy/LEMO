"use client";

/**
 * 帖子详情作者顶栏（2026-11-30 小红书语言改版）：
 * 返回 + 作者头像/名字 + 红描边「关注」胶囊（本人帖不渲染）+ 分享 + ⋮ 菜单
 * （本人管理 / 他人举报）。吸顶（thread.css .lm-posthead）。
 * 关注态挂载后读 follows（首帧不渲染按钮防水合跳变）；分享=复制链接。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AvatarLink from "@/components/ui/AvatarLink";
import { IconChevronLeft, IconMore, IconShare } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import PostManage from "@/features/feed/PostManage";
import ReportSheet from "@/features/feed/ReportSheet";
import { getFollowState, toggleFollow } from "@/lib/api";
import { copyText } from "@/lib/utils";
import type { Post } from "@/lib/types";

export default function PostHead({ post }: { post: Post }) {
  const router = useRouter();
  const toast = useToast();
  const { user, ready } = useAuth();
  const isOwn = Boolean(ready && user && post.authorId && user.id === post.authorId);
  const [followed, setFollowed] = useState(false);
  const [followReady, setFollowReady] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    if (isOwn || !post.authorId) {
      setFollowReady(true);
      return;
    }
    let alive = true;
    getFollowState(post.authorId)
      .then((v) => {
        if (alive) {
          setFollowed(v);
          setFollowReady(true);
        }
      })
      .catch(() => {
        if (alive) setFollowReady(true);
      });
    return () => {
      alive = false;
    };
  }, [isOwn, post.authorId]);

  const onFollow = async () => {
    const next = await toggleFollow(post.authorId);
    setFollowed(next);
    toast.show(next ? "已关注" : "已取消关注", next ? "success" : "info");
  };
  const onShare = async () => {
    const ok = await copyText(typeof window !== "undefined" ? window.location.href : "");
    toast.show(ok ? "链接已复制，快去分享吧" : "复制失败，请手动复制地址栏链接", ok ? "success" : "error");
  };

  return (
    <header className="lm-posthead">
      <button type="button" className="lm-icon-btn" aria-label="返回" onClick={() => router.back()}>
        <IconChevronLeft size={22} strokeWidth={2} />
      </button>
      <AvatarLink handle={post.authorHandle} name={post.authorName} cover={post.authorAvatar} size={32} artSize={15} />
      {post.authorHandle ? (
        <Link href={`/u/${post.authorHandle}`} className="lm-posthead__name lm-ellipsis-1">
          {post.authorName}
        </Link>
      ) : (
        <span className="lm-posthead__name lm-ellipsis-1">{post.authorName}</span>
      )}
      {!isOwn && followReady ? (
        <button
          type="button"
          className={`lm-posthead__follow${followed ? " lm-posthead__follow--on" : ""}`}
          aria-pressed={followed}
          onClick={() => void onFollow()}
        >
          {followed ? (
            "已关注"
          ) : (
            <>
              {/* 移动端小红书「关注」；桌面保持旧的「+ 关注」 */}
              <span className="lm-only-mobile">关注</span>
              <span className="lm-only-desktop">+ 关注</span>
            </>
          )}
        </button>
      ) : null}
      <span className="lm-posthead__spacer" />
      <button type="button" className="lm-icon-btn" aria-label="分享" onClick={() => void onShare()}>
        <IconShare size={18} />
      </button>
      <details className="lm-posthead__more">
        <summary className="lm-icon-btn" aria-label="更多">
          <IconMore size={18} />
        </summary>
        <div className="lm-posthead__menu lm-col">
          <PostManage post={post} />
          {isOwn ? null : (
            <button type="button" className="lm-list-item" onClick={() => setReportOpen(true)}>
              举报帖子
            </button>
          )}
        </div>
      </details>
      <ReportSheet
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        targetKind="post"
        targetId={post.id}
        postId={post.id}
        targetLabel="帖子"
      />
    </header>
  );
}