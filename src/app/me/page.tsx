"use client";

/**
 * 我（一级入口 5/5，路由 /me，向小红书看齐）
 * 结构：资料区（头像/昵称/LEMO号/数据行）+ 内容管理 + 互动（收藏/喜欢）+ 设置。
 * 收藏集功能暂时下线：展柜管理入口保留在「内容」菜单中。
 * 首版为客户端取数演示；后端接入后改为服务端会话渲染。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import {
  IconArchive,
  IconBell,
  IconCabinet,
  IconChevronRight,
  IconFileText,
  IconGlobe,
  IconHeart,
  IconHelp,
  IconShield,
  IconSliders,
  IconStar,
  IconUsers,
  type IconProps,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { getCurrentUser } from "@/lib/api";
import { useInteractions } from "@/lib/interactions";
import { formatCount } from "@/lib/utils";
import type { User } from "@/lib/types";

/** 菜单项定义（集中管理，方便增删）；图标统一为自绘线性 SVG */
interface MenuItem {
  icon: (p: IconProps) => React.ReactElement;
  label: string;
  href?: string;          // 有 href → 跳转；无 → 演示提示
  danger?: boolean;
}

const CONTENT_MENUS: MenuItem[] = [
  { icon: IconGlobe, label: "我的公开主页", href: "/u/suzaku" },
  { icon: IconCabinet, label: "我的展柜", href: "/cabinet" },
  { icon: IconFileText, label: "我的帖子" },
  { icon: IconArchive, label: "草稿箱" },
];

const SOCIAL_MENUS: MenuItem[] = [
  { icon: IconStar, label: "我的收藏", href: "/me/favorites" },
  { icon: IconHeart, label: "我的喜欢", href: "/me/likes" },
  { icon: IconUsers, label: "关注与粉丝" },
  { icon: IconBell, label: "消息通知", href: "/notifications" },
];

const SETTING_MENUS: MenuItem[] = [
  { icon: IconSliders, label: "账号与隐私设置" },
  { icon: IconShield, label: "内容安全与举报记录" },
  { icon: IconHelp, label: "帮助与反馈" },
];

export default function MePage() {
  const [user, setUser] = useState<User | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [notifyEnabled, setNotifyEnabled] = useState(true); // 演示用通知开关
  const { liked, favorited } = useInteractions();
  const toast = useToast();

  const load = () => {
    setLoadError(false);
    getCurrentUser()
      .then(setUser)
      .catch(() => setLoadError(true));
  };

  useEffect(load, []);

  /** 未接后端的功能统一给出清晰反馈，而不是无响应 */
  const onMenuClick = (item: MenuItem) => {
    if (!item.href) toast.show(`「${item.label}」将在后端接入后开放`, "info");
  };

  const onLogout = () => {
    // 重要/破坏性操作需确认（规范 §04.2 全局交互约束）
    if (window.confirm("确定退出登录吗？未发布的草稿会保留在本机。")) {
      toast.show("演示版：退出登录待接入账户系统", "info");
    }
  };

  const renderMenu = (items: MenuItem[], title: string) => (
    <section className="lm-col" style={{ gap: 8 }}>
      <h2 className="lm-section-title">{title}</h2>
      <div className="lm-panel">
        {items.map((item, i) => (
          <div key={item.label}>
            {i > 0 ? <div className="lm-panel__divider" /> : null}
            {item.href ? (
              <Link href={item.href} className="lm-list-item">
                <span className="lm-list-item__icon" aria-hidden>
                  <item.icon size={19} strokeWidth={1.7} />
                </span>
                <span className="lm-list-item__main">{item.label}</span>
                <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
                  <IconChevronRight size={15} strokeWidth={2} />
                </span>
              </Link>
            ) : (
              <button type="button" className="lm-list-item" onClick={() => onMenuClick(item)}>
                <span className="lm-list-item__icon" aria-hidden>
                  <item.icon size={19} strokeWidth={1.7} />
                </span>
                <span className="lm-list-item__main">{item.label}</span>
                <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
                  <IconChevronRight size={15} strokeWidth={2} />
                </span>
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <>
      <TopBar title="我" />
      <div className="lm-page lm-col" style={{ gap: 20, maxWidth: 720 }}>
        {loadError ? (
          <ErrorBox desc="个人资料加载失败，本地草稿不受影响" onRetry={load} />
        ) : !user ? (
          <SkeletonRows count={4} />
        ) : (
          <>
            {/* 资料区（小红书式：头像 + 昵称 + LEMO号 + 数据行） */}
            <section className="lm-col" style={{ gap: 10 }}>
              <div className="lm-row" style={{ gap: 14 }}>
                <Link href="/u/suzaku" style={{ width: 64, height: 64, borderRadius: "50%", overflow: "hidden", flex: "none" }} aria-label="查看我的公开主页">
                  <Cover cover={user.avatar} height={64} emojiSize={30} />
                </Link>
                <div className="lm-col" style={{ gap: 2, minWidth: 0 }}>
                  <span style={{ fontSize: 20, fontWeight: 700 }}>{user.name}</span>
                  <span className="lm-meta">LEMO号：{user.handle}</span>
                  {user.bio ? <span className="lm-muted lm-ellipsis-1" style={{ fontSize: 13 }}>{user.bio}</span> : null}
                </div>
              </div>
              {/* 数据行：关注 / 粉丝 / 喜欢·收藏（本机真实互动数，实时变化）/ 笔记 */}
              <div className="lm-row" style={{ gap: 20 }}>
                <span className="lm-meta">
                  关注 <b style={{ color: "var(--lemo-text)" }}>{formatCount(user.stats.following ?? 0)}</b>
                </span>
                <span className="lm-meta">
                  粉丝 <b style={{ color: "var(--lemo-text)" }}>{formatCount(user.stats.followers)}</b>
                </span>
                <span className="lm-meta">
                  喜欢·收藏 <b style={{ color: "var(--lemo-text)" }}>{formatCount(liked.length + favorited.length)}</b>
                </span>
                <span className="lm-meta">
                  笔记 <b style={{ color: "var(--lemo-text)" }}>{user.stats.posts}</b>
                </span>
              </div>
            </section>

            {renderMenu(SOCIAL_MENUS, "互动")}
            {renderMenu(CONTENT_MENUS, "内容")}

            {/* 设置区：通知开关（演示本地状态） */}
            <section className="lm-col" style={{ gap: 8 }}>
              <h2 className="lm-section-title">设置</h2>
              <div className="lm-panel">
                <div className="lm-list-item" style={{ cursor: "default" }}>
                  <span className="lm-list-item__icon" aria-hidden>
                    <IconBell size={19} strokeWidth={1.7} />
                  </span>
                  <span className="lm-list-item__main">站内基础通知</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={notifyEnabled}
                    aria-label="站内通知开关"
                    onClick={() => setNotifyEnabled((v) => !v)}
                    style={{
                      flex: "none", width: 48, height: 28, borderRadius: 999, border: "none", cursor: "pointer",
                      background: notifyEnabled ? "var(--lemo-primary)" : "var(--lemo-border)",
                      position: "relative", transition: "background 0.15s ease",
                    }}
                  >
                    <span
                      aria-hidden
                      style={{
                        position: "absolute", top: 3, left: notifyEnabled ? 23 : 3,
                        width: 22, height: 22, borderRadius: "50%", background: "#fff",
                        transition: "left 0.15s ease", boxShadow: "0 1px 3px rgba(0,0,0,.2)",
                      }}
                    />
                  </button>
                </div>
              </div>
            </section>

            {renderMenu(SETTING_MENUS, "更多设置")}

            <Button variant="danger" block onClick={onLogout}>
              退出登录（演示）
            </Button>

            <p className="lm-meta" style={{ textAlign: "center" }}>
              乐模 LEMO · 前端首版演示 · 账户体系待后端接入
            </p>
          </>
        )}
      </div>
    </>
  );
}
