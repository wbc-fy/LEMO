import Link from "next/link";
import Cover from "@/components/ui/Cover";
import type { ConversationCard } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

export default function ConversationList({ items }: { items: ConversationCard[] }) {
  return (
    <ul className="lm-msg-inbox__list">
      {items.map((conversation) => {
        const name = conversation.peer?.name || conversation.peer?.handle || "乐模用户";
        return (
          <li key={conversation.peerId}>
            <Link href={`/messages/${encodeURIComponent(conversation.peerId)}`} className="lm-msg-conv"
              aria-label={`与 ${name} 的私信${conversation.unread > 0 ? `，${conversation.unread} 条未读` : ""}`}>
              <span className="lm-msg-conv__avatar" aria-hidden="true">
                <Cover cover={conversation.peer?.avatar} height={48} artSize={22} />
              </span>
              <span className="lm-msg-conv__main">
                <strong className="lm-ellipsis-1">{name}</strong>
                <span className="lm-meta lm-ellipsis-1">{conversation.lastMessage}</span>
              </span>
              <span className="lm-msg-conv__right">
                <time className="lm-meta">{timeAgo(conversation.lastTime)}</time>
                {conversation.unread > 0 ? (
                  <span className="lm-msg-unread" aria-hidden="true">{conversation.unread > 99 ? "99+" : conversation.unread}</span>
                ) : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
