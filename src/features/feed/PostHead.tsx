"use client";


import { capabilities } from "@/lib/edition/capabilities";
import { featureFlags } from "@/lib/config";
import { showUnsupported } from "@/features/mascot/unsupported";

/**
 * 帖子详情作者顶栏（2026-12-03 移动端小红书排版对齐）：
 * 返回 + 作者头像/名字 + 红描边「关注」胶囊（本人帖不渲染）+ 分享箭头 + ⋮ 菜单
 * （本人管理 / 他人举报）。吸顶（thread.css .lm-posthead）。
 *
 * 两套语言（同一 DOM，CSS + 点击时媒体查询分流）：
 *   - 移动 <960：顶栏只有「分享箭头」，点击拉起「分享至」底部抽屉——
 *     邀请好友 / 微信好友 / 朋友圈 / QQ好友 / QQ空间 + 私信好友 / 复制链接 /
 *     举报（本人帖换成编辑、删除）。⋮ 隐藏，所有入口收进抽屉。
 *   - 桌面 ≥960：保持旧行为——分享=直接复制链接，⋮ 菜单照旧。
 * 关注态挂载后读 follows（首帧不渲染按钮防水合跳变）。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AvatarLink from "@/components/ui/AvatarLink";
import ConfirmActionSheet from "@/components/ui/ConfirmActionSheet";
import { navigateFromLayer } from "@/components/ui/useBackLayer";
import Sheet from "@/components/ui/Sheet";
import {
  IconCamera,
  IconChevronLeft,
  IconComment,
  IconEdit,
  IconFileText,
  IconFlag,
  IconForward,
  IconMore,
  IconSend,
  IconShare,
  IconStar,
  IconTrash,
  IconUsers,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import PostManage from "@/features/feed/PostManage";
import { isArchivedForumPost } from "@/lib/edition";
import ReportSheet from "@/features/feed/ReportSheet";
import { deletePost, getFollowState, toggleFollow } from "@/lib/api";
import { copyText } from "@/lib/utils";
import type { Post } from "@/lib/types";

export default function PostHead({ post }: { post: Post }) {
  const router = useRouter();
  const toast = useToast();
  const { user, ready, isRemote } = useAuth();
  const isOwn = Boolean(ready && user && post.authorId && user.id === post.authorId);
  const [followed, setFollowed] = useState(false);
  const [followReady, setFollowReady] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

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
    if (!capabilities.follow && !followed) return showUnsupported();
    const next = await toggleFollow(post.authorId);
    setFollowed(next);
    toast.show(next ? "已关注" : "已取消关注", next ? "success" : "info");
  };

  /** 复制任意地址并给统一成功/失败反馈；返回是否成功，便于先复制再跳转 */
  const copyWithToast = async (value: string, success: string) => {
    const ok = await copyText(value);
    toast.show(ok ? success : "复制失败，请手动复制地址栏链接", ok ? "success" : "error");
    return ok;
  };
  const pageUrl = () => (typeof window !== "undefined" ? window.location.href : "");

  /** 分享按钮：移动端拉「分享至」抽屉，桌面端保留旧「一点即复制」 */
  const onShare = () => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 959px)").matches) {
      setShareOpen(true);
      return;
    }
    void copyWithToast(pageUrl(), "链接已复制，快去分享吧");
  };

  const shareTo = async (app: string) => {
    const ok = await copyWithToast(pageUrl(), `链接已复制，去${app}粘贴给好友`);
    if (ok) setShareOpen(false);
  };

  const onInvite = async () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const ok = await copyWithToast(origin, "邀请链接已复制，发给好友一起玩");
    if (ok) setShareOpen(false);
  };

  const onPrivateShare = async () => {
    if (!capabilities.privateMessages) {
      // 先卸下模态遮罩，再让小乐提示。此分支不复制链接、不跳转。
      setShareOpen(false);
      requestAnimationFrame(() => showUnsupported());
      return;
    }
    const ok = await copyWithToast(pageUrl(), "链接已复制，去私信里粘贴给好友");
    if (!ok) return;
    setShareOpen(false);
    navigateFromLayer("/messages", router);
  };

  const onCopyTitle = async () => {
    const ok = await copyWithToast(post.title, "标题已复制");
    if (ok) setShareOpen(false);
  };

  const onReport = () => {
    setShareOpen(false);
    setReportOpen(true);
  };

  const onEdit = () => {
    setShareOpen(false);
    navigateFromLayer(`/publish?edit=${post.id}`, router);
  };

  const onDelete = async () => {
    if (deleting) return;
    setConfirmDelete(false);
    if (!isOwn) return;
    setDeleting(true);
    try {
      await deletePost(post.id);
      setShareOpen(false);
      toast.show("帖子已删除", "success");
      navigateFromLayer("/", router);
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "删除失败，请重试", "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <header className="lm-posthead">
      <button type="button" className="lm-icon-btn" aria-label="返回" onClick={() => router.back()}>
        <IconChevronLeft size={22} strokeWidth={2} />
      </button>
      <AvatarLink handle={post.authorHandle} name={post.authorName} cover={post.authorAvatar} size={36} artSize={16} />
      {post.authorHandle ? (
        <Link href={`/u/${post.authorHandle}`} className="lm-posthead__name lm-ellipsis-1">
          {post.platformSample && <span className="lm-meta">平台示例 · </span>}{post.authorName}
        </Link>
      ) : (
        <span className="lm-posthead__name lm-ellipsis-1">{post.platformSample && <span className="lm-meta">平台示例 · </span>}{post.authorName}</span>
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
      <button
        type="button"
        className="lm-icon-btn"
        aria-label="分享"
        aria-expanded={shareOpen}
        onClick={onShare}
      >
        {/* 移动端小红书的外发箭头；桌面沿用旧链条图标 */}
        <IconForward className="lm-only-mobile" size={22} strokeWidth={2.2} />
        <IconShare className="lm-only-desktop" size={18} />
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
      <ConfirmActionSheet open={confirmDelete && isOwn} title="删除帖子？"
        message={`「${post.title}」删除后无法恢复。`}
        action="确认删除" onClose={() => setConfirmDelete(false)} onConfirm={onDelete} />
      <ReportSheet
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        targetKind="post"
        targetId={post.id}
        postId={post.id}
        targetLabel="帖子"
      />

      {/* 移动端「分享至」抽屉：常驻分享入口 + 真实可用的复制/举报/管理 */}
      <Sheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="分享至"
        className="lm-sharesheet"
      >
        <div className="lm-sharesheet__grid">
          <button type="button" className="lm-sharesheet__item" onClick={() => void onInvite()}>
            <span className="lm-sharesheet__icon lm-sharesheet__icon--invite">
              <IconUsers size={26} />
            </span>
            <span>邀请好友</span>
          </button>
          <button type="button" className="lm-sharesheet__item" onClick={() => void shareTo("微信")}>
            <span className="lm-sharesheet__icon lm-sharesheet__icon--wechat">
              <IconComment size={26} />
            </span>
            <span>微信好友</span>
          </button>
          <button type="button" className="lm-sharesheet__item" onClick={() => void shareTo("朋友圈")}>
            <span className="lm-sharesheet__icon lm-sharesheet__icon--moments">
              <IconCamera size={26} />
            </span>
            <span>朋友圈</span>
          </button>
          <button type="button" className="lm-sharesheet__item" onClick={() => void shareTo("QQ")}>
            <span className="lm-sharesheet__icon lm-sharesheet__icon--qq">
              <b>QQ</b>
            </span>
            <span>QQ好友</span>
          </button>
          <button type="button" className="lm-sharesheet__item" onClick={() => void shareTo("QQ空间")}>
            <span className="lm-sharesheet__icon lm-sharesheet__icon--qzone">
              <IconStar size={26} filled />
            </span>
            <span>QQ空间</span>
          </button>
        </div>

        <div className="lm-sharesheet__divider" />

        <div className="lm-sharesheet__grid lm-sharesheet__grid--tools">
          {(!capabilities.privateMessages || featureFlags.privateMessages) && <button type="button" className="lm-sharesheet__item" onClick={() => void onPrivateShare()}>
            <span className="lm-sharesheet__tool">
              <IconSend size={22} />
            </span>
            <span>私信好友</span>
          </button>}
          <button
            type="button"
            className="lm-sharesheet__item"
            onClick={() => {
              void copyWithToast(pageUrl(), "链接已复制，快去分享吧").then((ok) => {
                if (ok) setShareOpen(false);
              });
            }}
          >
            <span className="lm-sharesheet__tool">
              <IconShare size={22} />
            </span>
            <span>复制链接</span>
          </button>
          {isOwn && isRemote ? (
            <>
              {!isArchivedForumPost(post) && <button type="button" className="lm-sharesheet__item" onClick={onEdit}>
                <span className="lm-sharesheet__tool">
                  <IconEdit size={22} />
                </span>
                <span>编辑帖子</span>
              </button>}
              <button
                type="button"
                className="lm-sharesheet__item"
                onClick={() => { setShareOpen(false); setConfirmDelete(true); }}
                aria-busy={deleting || undefined}
              >
                <span className="lm-sharesheet__tool lm-sharesheet__tool--danger">
                  <IconTrash size={22} />
                </span>
                <span>{deleting ? "删除中…" : "删除帖子"}</span>
              </button>
            </>
          ) : !isOwn ? (
            <>
              <button type="button" className="lm-sharesheet__item" onClick={() => void onCopyTitle()}>
                <span className="lm-sharesheet__tool">
                  <IconFileText size={22} />
                </span>
                <span>复制标题</span>
              </button>
              <button type="button" className="lm-sharesheet__item" onClick={onReport}>
                <span className="lm-sharesheet__tool lm-sharesheet__tool--danger">
                  <IconFlag size={22} />
                </span>
                <span>举报</span>
              </button>
            </>
          ) : null}
        </div>

        <p className="lm-sharesheet__hint">微信 / QQ 会先复制链接，去对应 App 粘贴即可</p>
      </Sheet>
    </header>
  );
}
