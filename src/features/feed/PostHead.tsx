"use client";

/**
 * 帖子详情作者顶栏（2026-12-03 移动端小红书排版对齐）：
 * 返回 + 作者头像/名字 + 红描边「关注」胶囊（本人帖不渲染）+ 分享箭头 + ⋮ 菜单
 * （本人管理 / 他人举报）。吸顶（thread.css .lm-posthead）。
 *
 * 两套语言（同一 DOM，CSS + 点击时媒体查询分流）：
 *   - 移动 <960：顶栏只有「分享箭头」，点击弹出分享面板（复制链接 / 生成分享图 /
 *     举报 / 本人帖的编辑删除）。⋮ 在移动端隐藏——举报与管理都收进分享面板，
 *     避免顶栏多一个小红书没有的入口。
 *   - 桌面 ≥960：保持旧行为——分享=直接复制链接，⋮ 菜单照旧。
 * 关注态挂载后读 follows（首帧不渲染按钮防水合跳变）；分享=复制链接。
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AvatarLink from "@/components/ui/AvatarLink";
import { IconChevronLeft, IconForward, IconMore, IconShare } from "@/components/ui/Icons";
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
  const [shareOpen, setShareOpen] = useState(false);
  const shareRef = useRef<HTMLDivElement>(null);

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

  /* 分享面板点外面关闭（移动端；桌面端不打开面板） */
  useEffect(() => {
    if (!shareOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!shareRef.current?.contains(e.target as Node)) setShareOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShareOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [shareOpen]);

  const onFollow = async () => {
    const next = await toggleFollow(post.authorId);
    setFollowed(next);
    toast.show(next ? "已关注" : "已取消关注", next ? "success" : "info");
  };
  const copyLink = async () => {
    const ok = await copyText(typeof window !== "undefined" ? window.location.href : "");
    toast.show(ok ? "链接已复制，快去分享吧" : "复制失败，请手动复制地址栏链接", ok ? "success" : "error");
  };
  /** 分享按钮：移动端拉面板，桌面端保留旧「一点即复制」 */
  const onShare = () => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 959px)").matches) {
      setShareOpen((v) => !v);
      return;
    }
    void copyLink();
  };

  return (
    <header className="lm-posthead">
      <button type="button" className="lm-icon-btn" aria-label="返回" onClick={() => router.back()}>
        <IconChevronLeft size={22} strokeWidth={2} />
      </button>
      <AvatarLink handle={post.authorHandle} name={post.authorName} cover={post.authorAvatar} size={36} artSize={16} />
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
      <div className="lm-posthead__sharewrap" ref={shareRef}>
        <button
          type="button"
          className="lm-icon-btn"
          aria-label="分享"
          aria-expanded={shareOpen}
          onClick={onShare}
        >
          {/* 移动端小红书的外发箭头；桌面沿用旧链条图标 */}
          <IconForward className="lm-only-mobile" size={22} strokeWidth={2} />
          <IconShare className="lm-only-desktop" size={18} />
        </button>
        {shareOpen ? (
          <div className="lm-posthead__sharemenu lm-col" role="menu" aria-label="分享与更多">
            <button
              type="button"
              role="menuitem"
              className="lm-posthead__shareitem"
              onClick={() => {
                setShareOpen(false);
                void copyLink();
              }}
            >
              复制链接
            </button>
            <button
              type="button"
              role="menuitem"
              className="lm-posthead__shareitem"
              onClick={() => {
                setShareOpen(false);
                toast.show("分享图功能即将上线，已记入待办", "info");
              }}
            >
              生成分享图
            </button>
            {!isOwn ? (
              <button
                type="button"
                role="menuitem"
                className="lm-posthead__shareitem"
                onClick={() => {
                  setShareOpen(false);
                  setReportOpen(true);
                }}
              >
                举报帖子
              </button>
            ) : (
              <div className="lm-posthead__sharemanage">
                <PostManage post={post} />
              </div>
            )}
          </div>
        ) : null}
      </div>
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
