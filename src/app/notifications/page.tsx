/**
 * 消息通知（路由 /notifications，向小红书"消息"页看齐）
 * 互动消息列表：赞 / 收藏 / 评论 / 关注 / 系统，
 * 带 postId 的消息点击跳转笔记详情。首版 mock 数据，后端接入后走会话接口。
 */
import Link from "next/link";
import type { ReactNode } from "react";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";
import {
  IconBell,
  IconComment,
  IconHeart,
  IconMegaphone,
  IconStar,
  IconUsers,
} from "@/components/ui/Icons";
import { getNotifications } from "@/lib/api";
import type { NotificationKind } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

export const metadata = { title: "消息" };

/** 消息类型 → 角标视觉（自绘线性图标 + 同色系浅底；不只靠颜色区分）
 *  glyph 为 emoji 字形，仅用于无头像时的渐变占位封面（内容型，保留 emoji） */
const KIND_META: Record<
  NotificationKind,
  { icon: ReactNode; glyph: string; bg: string; color: string }
> = {
  like: { icon: <IconHeart size={11} strokeWidth={2.2} filled />, glyph: "❤️", bg: "#ffe4e8", color: "#d6456e" },
  favorite: { icon: <IconStar size={11} strokeWidth={2.2} filled />, glyph: "⭐", bg: "#fff3d6", color: "#b45309" },
  comment: { icon: <IconComment size={11} strokeWidth={2.2} />, glyph: "💬", bg: "#e8f0fe", color: "#3b6fd4" },
  follow: { icon: <IconUsers size={11} strokeWidth={2.2} />, glyph: "👤", bg: "#e5f8ee", color: "#2f9e63" },
  system: { icon: <IconMegaphone size={11} strokeWidth={2.2} />, glyph: "📢", bg: "#f0f0f0", color: "#6b7280" },
};

export default async function NotificationsPage() {
  const notifications = await getNotifications();

  return (
    <>
      <TopBar title="消息" showBack />
      <div className="lm-page" style={{ maxWidth: 720 }}>
        {notifications.length === 0 ? (
          <EmptyState icon={<IconBell size={40} strokeWidth={1.5} />} text="暂时没有新消息" />
        ) : (
          <div className="lm-panel">
            {notifications.map((n, i) => {
              const meta = KIND_META[n.kind] ?? KIND_META.system;
              const inner = (
                <div className="lm-list-item" style={{ alignItems: "flex-start" }}>
                  {/* 头像 + 类型角标（小红书式：头像右下角小圆标） */}
                  <span style={{ position: "relative", flex: "none", width: 44, height: 44 }}>
                    <span style={{ display: "block", width: 44, height: 44, borderRadius: "50%", overflow: "hidden" }}>
                      <Cover
                        cover={n.actorAvatar ?? { gradient: ["#d9d9d9", "#f0f0f0"], emoji: meta.glyph }}
                        height={44}
                        emojiSize={20}
                      />
                    </span>
                    <span
                      aria-hidden
                      style={{
                        position: "absolute", right: -2, bottom: -2,
                        width: 18, height: 18, borderRadius: "50%",
                        background: meta.bg, color: meta.color,
                        display: "flex", alignItems: "center", justifyContent: "center",
                      }}
                    >
                      {meta.icon}
                    </span>
                  </span>
                  <span className="lm-list-item__main" style={{ minWidth: 0 }}>
                    <span style={{ fontSize: 14 }}>
                      {n.actorName ? <b>{n.actorName}</b> : null} {n.text}
                    </span>
                    <span className="lm-meta" style={{ display: "block", marginTop: 2 }}>{timeAgo(n.time)}</span>
                  </span>
                  <span className="lm-meta" style={{ flex: "none" }}>{n.postId ? "查看 ›" : ""}</span>
                </div>
              );
              return (
                <div key={n.id}>
                  {i > 0 ? <div className="lm-panel__divider" /> : null}
                  {n.postId ? (
                    <Link href={`/posts/${n.postId}`} style={{ display: "block" }} aria-label={`查看消息相关笔记：${n.text}`}>
                      {inner}
                    </Link>
                  ) : (
                    inner
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
