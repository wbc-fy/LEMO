"use client";

import Cover from "@/components/ui/Cover";
import { StickerText } from "@/components/ui/XiaoleSticker";
import { IconMore } from "@/components/ui/Icons";
import type { CoverStyle, PrivateMessageRow } from "@/lib/types";
import { cn } from "@/lib/utils";

interface MessageBubbleProps {
  message: PrivateMessageRow;
  mine: boolean;
  avatar?: CoverStyle;
  onActions: (trigger: HTMLButtonElement) => void;
}

export default function MessageBubble({ message, mine, avatar, onActions }: MessageBubbleProps) {
  const actions = (
    <button type="button" className="lm-msg-more" aria-label="消息操作" aria-haspopup="dialog"
      onClick={(event) => onActions(event.currentTarget)}>
      <IconMore size={18} aria-hidden />
    </button>
  );

  return (
    <div className={cn("lm-msg-row", mine ? "lm-msg-row--mine" : "lm-msg-row--peer")}>
      {mine ? actions : (
        <span className="lm-msg-row__avatar" aria-hidden>
          {avatar ? <Cover cover={avatar} height={32} artSize={16} /> : null}
        </span>
      )}
      <div className={cn("lm-msg-bubble", mine ? "lm-msg-bubble--mine" : "lm-msg-bubble--peer")}>
        <StickerText text={message.text} />
      </div>
      {!mine ? actions : null}
    </div>
  );
}
