"use client";

/**
 * 通知客户端加载器（批次4，照 CabinetLoader 先例）——为什么存在：
 * 批次4 起通知是服务端事实（pb_hooks 产行，list 规则按 ownerId 隔离本人），
 * 读会话必须经 localStorage（RSC 读不到）→ 取数下沉客户端；page.tsx 保留为
 * 瘦 RSC 壳（metadata + TopBar + 挂本组件），视觉与旧版一致。
 *
 * realtime（批次4 首创，批次5③ 扩三 action）：挂载期订阅 notifications 集合
 * （filter ownerId=本人，订阅本身也受服务端 list 规则约束——他人通知不会广播
 * 到本会话）→ create prepend（按 id 去重）；update（服务端聚合刷新：同人反复
 * 点赞/关注，time/文案更新）按 id 替换并置顶；delete（撤回：取消点赞/收藏、
 * 取关、删评论）按 id 移除——三种事件都实时反映，免刷新。卸载解除订阅。
 * 登出/mock 模式订阅为 noop，列表回落 mock 内容（不设登录墙，
 * 与"消息"页一贯的演示行为一致）。
 *
 * 依赖 uid（而非 user 对象）触发重取：登录身份切换时自动按新会话重拉+重订阅，
 * 同时避免 useAuth 对象身份抖动导致无谓重取。
 */
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import Cover from "@/components/ui/Cover";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import {
  IconBell,
  IconComment,
  IconHeart,
  IconMegaphone,
  IconStar,
  IconUsers,
} from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import { getNotifications, markNotifsSeen, subscribeNotifications } from "@/lib/api";
import type { AppNotification, NotificationKind } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

/** 消息类型 → 角标视觉（自绘线性图标 + 同色系浅底；不只靠颜色区分）
 *  glyph 仅作无头像时渐变占位封面的语义键（渲染层查 coverArt 出自绘线描图形） */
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

export default function NotificationsLoader({ kinds }: { kinds?: NotificationKind[] } = {}) {
  const { user, isRemote } = useAuth();
  const uid = user?.id ?? "";
  const [list, setList] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const isAll = kinds === undefined;

  useEffect(() => {
    let active = true;
    setError(false);
    void (async () => {
      try {
        const data = await getNotifications();
        if (active) setList(data);
        /* 「已读基线」只在远程 + 有会话 + 列表拉到之后才置（批次14 红点归零）：
           mock 垫底与离线态置位等于凭空抹掉真实未读；拉取失败走 catch 不置位，
           下次进页仍会报数——宁可多亮一轮，不可漏亮 */
        if (active && isAll && uid && isRemote) void markNotifsSeen();
      } catch {
        if (active) setError(true);
      }
    })();
    /* realtime 订阅：仅远程+登录生效（subscribeNotifications 内部门控返回 noop）；
       批次5③ 三 action 分支（语义见 subscribeNotifications 注释） */
    let unsub: (() => void) | undefined;
    void subscribeNotifications(({ action, item }) => {
      if (!active) return;
      setList((prev) => {
        const base = prev ?? [];
        if (action === "delete") {
          // 撤回：按 id 移除（查无此 id 说明首屏未含，prev 原样返回防重渲染）
          const next = base.filter((x) => x.id !== item.id);
          return next.length === base.length ? prev : next;
        }
        if (action === "update") {
          // 聚合刷新：移除旧行后 prepend（time 已刷新 → 置顶符合时间序）；
          // 列表原本没有该行（首屏拉取后服务端才聚合出）则等效新增
          return [item, ...base.filter((x) => x.id !== item.id)];
        }
        if (base.some((x) => x.id === item.id)) return prev; // create 按 id 去重
        return [item, ...base]; // 新消息 prepend 置顶
      });
    }).then((fn) => {
      if (active) unsub = fn;
      else fn(); // 组件已卸载：立即解除，防订阅泄漏
    });
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [uid, isRemote, isAll, reloadKey]);

  if (error) {
    return <ErrorBox desc="消息加载失败，请重试" onRetry={() => setReloadKey((k) => k + 1)} />;
  }
  if (!list) return <SkeletonRows count={4} />;
  const visible = kinds ? list.filter((item) => kinds.includes(item.kind)) : list;
  if (visible.length === 0) {
    return <EmptyState icon={<IconBell size={40} strokeWidth={1.5} />} text={kinds ? "暂时没有这类通知" : "暂时没有新消息"} />;
  }

  return (
    <div className="lm-panel">
      {visible.map((n, i) => {
        const meta = KIND_META[n.kind] ?? KIND_META.system;
        const inner = (
          <div className="lm-list-item" style={{ alignItems: "flex-start" }}>
            {/* 头像 + 类型角标（小红书式：头像右下角小圆标） */}
            <span style={{ position: "relative", flex: "none", width: 44, height: 44 }}>
              <span style={{ display: "block", width: 44, height: 44, borderRadius: "50%", overflow: "hidden" }}>
                <Cover
                  cover={n.actorAvatar ?? { gradient: ["#d9d9d9", "#f0f0f0"], emoji: meta.glyph }}
                  height={44}
                  artSize={20}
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
  );
}
