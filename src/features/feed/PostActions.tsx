"use client";

/**
 * 帖子详情互动条（向小红书看齐）：
 * ❤ 喜欢（红，本地状态切换）/ ★ 收藏（黄，存入"我的收藏"）/
 * 💬 评论数 / 分享（复制链接）/ 举报
 * 喜欢与收藏经 interactions 状态中心广播，全站组件即时联动。
 * 举报（批次6③ 真实化）：ReportSheet → reports 集合（处置在 PB /_/ 后台）；
 * 本人帖子不渲染举报入口（authorId 门控，PostManage 同款身份判定思路）。
 */
import { useState } from "react";
import { IconComment, IconFlag, IconHeart, IconShare, IconStar } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import ReportSheet from "@/features/feed/ReportSheet";
import { useInteractions } from "@/lib/interactions";
import { copyText, formatCount } from "@/lib/utils";

interface PostActionsProps {
  postId: string;
  /** 初始喜欢数（来自服务端数据） */
  initialLikes: number;
  commentCount: number;
  /** 帖子作者 ID（批次6③：本人帖隐藏举报入口；调用方从 post.authorId 透传） */
  authorId?: string;
}

export default function PostActions({ postId, initialLikes, commentCount, authorId }: PostActionsProps) {
  /* 互动状态中心：首帧空状态（水合安全），挂载后自动同步本地记录 */
  const { isLiked, isFavorited, toggleLike, toggleFavorite, likeCountOf } = useInteractions();
  const liked = isLiked(postId);
  const favorited = isFavorited(postId);
  /* 服务端 likes 已含本机赞，乐观增量只在写穿回拉前叠加（双重计数根因①修复） */
  const likes = likeCountOf(postId, initialLikes ?? 0);
  const toast = useToast();
  /* 批次6③ 举报：本人帖隐藏入口（身份就绪且 authorId 匹配才判定"本人"，
     未就绪时按非本人渲染——多显示入口无害，误报自己会被 UNIQUE 幂等兜底） */
  const { user, ready } = useAuth();
  const isOwn = Boolean(ready && user && authorId && authorId === user.id);
  const [reportOpen, setReportOpen] = useState(false);

  const onLike = () => {
    const nowLiked = toggleLike(postId);
    if (nowLiked) toast.show("已喜欢，可在「我的喜欢」中查看", "success");
  };

  const onFavorite = () => {
    const nowFav = toggleFavorite(postId);
    toast.show(
      nowFav ? "已收藏，可在「我的收藏」中查看" : "已取消收藏",
      nowFav ? "success" : "info"
    );
  };

  const onShare = async () => {
    const ok = await copyText(typeof window !== "undefined" ? window.location.href : "");
    toast.show(ok ? "链接已复制，快去分享吧" : "复制失败，请手动复制地址栏链接", ok ? "success" : "error");
  };

  const btnStyle = {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    padding: "0 14px",
    border: "1px solid var(--lemo-border)",
    borderRadius: 999,
    background: "var(--lemo-surface)",
    cursor: "pointer",
    fontSize: 13,
  } as const;

  return (
    <>
    <div className="lm-row" style={{ gap: 10, flexWrap: "wrap" }}>
      {/* 喜欢：小红书红 */}
      <button
        type="button"
        style={{
          ...btnStyle,
          borderColor: liked ? "var(--lemo-primary)" : undefined,
          color: liked ? "var(--lemo-primary)" : undefined,
          fontWeight: liked ? 700 : 400,
          background: liked ? "var(--lemo-primary-soft)" : btnStyle.background,
        }}
        aria-pressed={liked}
        aria-label={liked ? "取消喜欢" : "喜欢"}
        onClick={onLike}
      >
        <IconHeart size={17} filled={liked} /> {formatCount(likes)}
      </button>
      {/* 收藏：小红书黄星 */}
      <button
        type="button"
        style={{
          ...btnStyle,
          borderColor: favorited ? "var(--lemo-star)" : undefined,
          color: favorited ? "#b27a00" : undefined,
          fontWeight: favorited ? 700 : 400,
        }}
        aria-pressed={favorited}
        aria-label={favorited ? "取消收藏" : "收藏"}
        onClick={onFavorite}
      >
        <IconStar size={17} filled={favorited} style={{ color: favorited ? "var(--lemo-star)" : undefined }} />
        {favorited ? "已收藏" : "收藏"}
      </button>
      <span style={{ ...btnStyle, cursor: "default" }} aria-label={`${commentCount} 条评论`}>
        <IconComment size={17} /> {formatCount(commentCount)}
      </span>
      <button type="button" style={btnStyle} onClick={onShare}>
        <IconShare size={17} /> 分享
      </button>
      {isOwn ? null : (
        <button
          type="button"
          style={{ ...btnStyle, color: "var(--lemo-text-muted)" }}
          onClick={() => setReportOpen(true)}
        >
          <IconFlag size={17} /> 举报
        </button>
      )}
    </div>
    {/* 举报抽屉（批次6③）：帖子级举报，targetId = postId（legacyId 双写） */}
    <ReportSheet
      open={reportOpen}
      onClose={() => setReportOpen(false)}
      targetKind="post"
      targetId={postId}
      postId={postId}
      targetLabel="帖子"
    />
    </>
  );
}
