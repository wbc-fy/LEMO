"use client";

import { capabilities } from "@/lib/edition/capabilities";
import { IconHeart, IconSmile } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { StickerText } from "@/components/ui/XiaoleSticker";
import { stickerByToken } from "@lemo/mascot/stickers";
import { COMMENT_REACTIONS, type CommentEngagement } from "@/lib/api";
import type { PostComment } from "@/lib/types";
import { formatCount } from "@/lib/utils";
import { showUnsupported } from "@/features/mascot/unsupported";

export function useCommentReactions({
  engageOf, engagementStatus, engagementScope, pickerFor, setPickerFor, setStickers,
  ensureEngagementReady, onToggleReaction,
}: {
  engageOf(id: string): CommentEngagement;
  engagementStatus: "loading" | "error" | "ready";
  engagementScope: string;
  pickerFor: string | null;
  setPickerFor(value: string | null): void;
  setStickers(value: { scope: string; id: string }): void;
  ensureEngagementReady(): boolean;
  onToggleReaction(comment: PostComment, emoji?: string): Promise<void>;
}) {
  const toast = useToast();
  const engagementHint = {
    loading: "评论数据加载中",
    error: "互动加载失败，点击重试",
    ready: undefined,
  }[engagementStatus];
  /** 行内互动簇：❤ 点赞 + ☺ 表情。
   *  mock 内嵌评论也渲染（排版与小红书一致），点击走 onToggleReaction 的诚实提示。 */
  const engageButtons = (c: PostComment) => {
    const e = engageOf(c.id);
    const serverBacked = Boolean(c.rowId);
    return (
      <span className="lm-cmt__engage">
        <button
          type="button"
          className="lm-cmt__like"
          aria-pressed={e.liked}
          aria-label={e.liked ? "取消点赞" : "点赞"}
          aria-disabled={!serverBacked || engagementStatus === "loading" || undefined}
          title={serverBacked ? engagementHint : "演示评论暂不支持互动"}
          onClick={() => void onToggleReaction(c)}
        >
          <IconHeart size={18} filled={e.liked} />
          <span className="lm-reaction-count">{e.likes > 0 ? formatCount(e.likes) : ""}</span>
        </button>
        <button
          type="button"
          className="lm-cmt__emoji-btn"
          aria-label="表情回应"
          aria-expanded={pickerFor === c.id}
          aria-disabled={!serverBacked || engagementStatus === "loading" || undefined}
          title={serverBacked ? engagementHint : "演示评论暂不支持互动"}
          onClick={() => {
            if (!capabilities.reactions) return showUnsupported();
            if (!serverBacked) {
              toast.show("这条是演示评论，点赞与表情暂不可用", "info");
              return;
            }
            if (ensureEngagementReady()) setPickerFor(pickerFor === c.id ? null : c.id);
          }}
        >
          <IconSmile size={19} />
        </button>
        {serverBacked && pickerFor === c.id ? (
          <div className={!capabilities.stickers ? "lm-cmt__picker" : "lm-cmt__picker lm-cmt__picker--stickers"} role="menu" aria-label="选择表情">
            {COMMENT_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                role="menuitem"
                aria-pressed={Boolean(e.mine[emoji])}
                className={e.mine[emoji] ? "is-mine" : undefined}
                onClick={() => void onToggleReaction(c, emoji)}
              >
                {emoji}
              </button>
            ))}
            {capabilities.stickers && (
              <button type="button" role="menuitem" aria-haspopup="dialog" className="lm-cmt__sticker-more"
                onClick={() => {
                  setPickerFor(null);
                  setStickers({ scope: engagementScope, id: c.id });
                }}>小乐表情</button>
            )}
          </div>
        ) : null}
      </span>
    );
  };

  /** 表情回复气泡（有点过的表情才出现；点气泡 = 同款取消/加入） */
  const reactionsRow = (c: PostComment) => {
    if (!c.rowId) return null; // mock 内嵌评论没有服务端行
    const e = engageOf(c.id);
    const items = Object.entries(e.reactions).filter(([, n]) => n > 0);
    if (!items.length) return null;
    return (
      <div className="lm-cmt__reactions">
        {items.map(([emoji, n]) => (
          <button
            key={emoji}
            type="button"
            className={`lm-cmt__chip${e.mine[emoji] ? " is-mine" : ""}`}
            aria-pressed={Boolean(e.mine[emoji])}
            aria-label={`${emoji} ${n} 人`}
            onClick={() => void onToggleReaction(c, emoji)}
          >
            {stickerByToken(emoji) ? <StickerText text={emoji} /> : emoji} {formatCount(n)}
          </button>
        ))}
      </div>
    );
  };

  return { engageButtons, reactionsRow };
}
