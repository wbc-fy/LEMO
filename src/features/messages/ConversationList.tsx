"use client";

/**
 * 会话卡片列表（批次12，纯展示）—— MessagesLoader 消费。
 * 整卡 Link → /messages/[peerId]（贴吧私信列表语义）：48px 圆头像 + 名字 +
 * 末条消息单行截断 + timeAgo + 未读徽标（99+ 截断在渲染处）。
 * peer=null（资料批查失败/账号注销）回落「用户 <id前6位>」，不留空白卡。
 * unread 是「已拉流内计数」近似值（R2）——精确未读数以 MessagesBadge 的
 * getUnreadCount 权威道为准，两处口径差异属设计内。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import type { ConversationCard } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

export default function ConversationList({ items }: { items: ConversationCard[] }) {
  return (
    <div className="lm-panel">
      {items.map((c, i) => {
        const name = c.peer?.name ?? `用户 ${c.peerId.slice(0, 6)}`;
        return (
          <div key={c.peerId}>
            {i > 0 ? <div className="lm-panel__divider" /> : null}
            <Link
              href={`/messages/${c.peerId}`}
              className="lm-msg-conv"
              aria-label={`与 ${name} 的私信${c.unread > 0 ? `，${c.unread} 条未读` : ""}`}
            >
              <span className="lm-msg-conv__avatar" aria-hidden>
                <Cover cover={c.peer?.avatar} height={48} emojiSize={22} />
              </span>
              <span className="lm-msg-conv__main">
                <b className="lm-ellipsis-1" style={{ fontSize: 14.5 }}>{name}</b>
                <span className="lm-meta lm-ellipsis-1">{c.lastMessage}</span>
              </span>
              <span className="lm-msg-conv__right">
                <span className="lm-meta" style={{ fontSize: 11 }}>{timeAgo(c.lastTime)}</span>
                {c.unread > 0 ? (
                  <span className="lm-msg-unread">{c.unread > 99 ? "99+" : c.unread}</span>
                ) : null}
              </span>
            </Link>
          </div>
        );
      })}
    </div>
  );
}
