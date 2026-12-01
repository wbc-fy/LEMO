import Link from "next/link";
import { IconComment, IconHeart, IconUsers } from "@/components/ui/Icons";
import MessagesBadge from "@/features/messages/MessagesBadge";
import type { NotificationKind } from "@/lib/types";

export const notificationGroups = [
  { id: "reactions", label: "赞与收藏", icon: IconHeart, kinds: ["like", "favorite"] },
  { id: "follows", label: "新增关注", icon: IconUsers, kinds: ["follow"] },
  { id: "comments", label: "评论回复", icon: IconComment, kinds: ["comment"] },
] satisfies { id: string; label: string; icon: typeof IconHeart; kinds: NotificationKind[] }[];

export default function MessageNavigation({
  current,
  group,
}: {
  current: "messages" | "notifications";
  group?: string;
}) {
  return (
    <nav className="lm-v3-message-nav" aria-label="消息分区">
      <div className="lm-v3-message-nav__groups">
        {notificationGroups.map(({ id, label, icon: Icon }) => (
          <Link
            key={id}
            href={`/notifications?group=${id}`}
            className="lm-v3-message-nav__group"
            aria-current={group === id ? "page" : undefined}
          >
            <span className={`lm-v3-message-nav__icon lm-v3-message-nav__icon--${id}`}>
              <Icon size={30} strokeWidth={2} aria-hidden />
            </span>
            <span>{label}</span>
          </Link>
        ))}
      </div>
      <div className="lm-v3-message-nav__other">
        <Link href="/notifications" aria-current={current === "notifications" && !group ? "page" : undefined}>
          全部通知
        </Link>
        <MessagesBadge current={current === "messages"} />
      </div>
    </nav>
  );
}
