"use client";

/**
 * 帖子详情互动条（向小红书看齐）：
 * ❤ 喜欢（红，本地状态切换）/ ★ 收藏（黄，存入"我的收藏"）/
 * 💬 评论数 / 分享（复制链接）/ 举报（演示提示）
 * 喜欢与收藏经 interactions 状态中心广播，全站组件即时联动。
 */
import { IconComment, IconFlag, IconHeart, IconShare, IconStar } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useInteractions } from "@/lib/interactions";
import { copyText, formatCount } from "@/lib/utils";

interface PostActionsProps {
  postId: string;
  /** 初始喜欢数（来自服务端数据） */
  initialLikes: number;
  commentCount: number;
}

export default function PostActions({ postId, initialLikes, commentCount }: PostActionsProps) {
  /* 互动状态中心：首帧空状态（水合安全），挂载后自动同步本地记录 */
  const { isLiked, isFavorited, toggleLike, toggleFavorite } = useInteractions();
  const liked = isLiked(postId);
  const favorited = isFavorited(postId);
  const likes = Math.max(0, (initialLikes ?? 0) + (liked ? 1 : 0));
  const toast = useToast();

  const onLike = () => {
    const nowLiked = toggleLike(postId);
    if (nowLiked) toast.show("已喜欢 ❤ 可在「我的喜欢」中查看", "success");
  };

  const onFavorite = () => {
    const nowFav = toggleFavorite(postId);
    toast.show(
      nowFav ? "已收藏 ★ 可在「我的收藏」中查看" : "已取消收藏",
      nowFav ? "success" : "info"
    );
  };

  const onShare = async () => {
    const ok = await copyText(typeof window !== "undefined" ? window.location.href : "");
    toast.show(ok ? "链接已复制，快去分享吧" : "复制失败，请手动复制地址栏链接", ok ? "success" : "error");
  };

  const onReport = () => {
    toast.show("举报入口（演示）：正式版将提交至内容安全审核", "info");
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
      <button type="button" style={{ ...btnStyle, color: "var(--lemo-text-muted)" }} onClick={onReport}>
        <IconFlag size={17} /> 举报
      </button>
    </div>
  );
}
