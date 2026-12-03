"use client";

/**
 * 我（一级入口，路由 /me）—— 按 V3.1 指南 13「个人中心」重排结构。
 *
 * 结构（自上而下，与指南一致）：
 *   资料（头像 / 昵称 / LEMO 号 / 简介 / 编辑资料）
 *   → 真实统计（笔记 / 粉丝 / 关注 / 获赞；加载中显示「—」不用 0 冒充）
 *   → 四个快捷入口（展柜 / 收藏 / 喜欢 / 消息）
 *   → 创作者中心（已发布 / 草稿 / 近期浏览 + 我的笔记、草稿箱入口；按功能开关）
 *   → 账号与隐私（编辑资料 / 黑名单 / 举报记录 / 帮助与反馈；运营后台仅管理员）
 *   → 小乐与工具
 *   → 退出登录
 *
 * 原则：
 * - 统计一律取服务端真值；未接入的指标显示「—」并标注，不用 0 或演示数冒充；
 * - 头像与昵称进公开主页（指南「头像或昵称进公开主页」），编辑资料另有显式按钮；
 * - 创作者中心按 `featureFlags.modPartsIndex` 门控，无作品时给发布入口；
 * - 未登录 / 加载 / 失败三态沿用原实现（LoginPrompt / 骨架 / 可重试）。
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import {
  IconArchive,
  IconBan,
  IconCabinet,
  IconChevronRight,
  IconFileText,
  IconFlag,
  IconHeart,
  IconHelp,
  IconMail,
  IconShield,
  IconSliders,
  IconSpark,
  IconStar,
  IconUsers,
  IconWrench,
  type IconProps,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getUserStats, getPostsByAuthor } from "@/lib/api";
import { listMyModParts } from "@/lib/api/modparts";
import { featureFlags } from "@/lib/config";
import { logout } from "@/lib/pocketbase";
import type { ModPart, User } from "@/lib/types";
import { formatCount } from "@/lib/utils";

const QUICK_LINKS: { icon: (p: IconProps) => React.ReactElement; label: string; href: string }[] = [
  { icon: IconCabinet, label: "展柜", href: "/cabinet" },
  { icon: IconStar, label: "收藏", href: "/me/favorites" },
  { icon: IconHeart, label: "喜欢", href: "/me/likes" },
  {
    icon: IconMail,
    label: "消息",
    href: featureFlags.privateMessages ? "/messages" : "/notifications",
  },
];

interface Row {
  icon: (p: IconProps) => React.ReactElement;
  label: string;
  href: string;
  extra?: string;
}

const accountRows = (isAdmin: boolean): Row[] => [
  { icon: IconSliders, label: "编辑资料", href: "/me/edit" },
  ...(featureFlags.privateMessages ? [{ icon: IconBan, label: "黑名单", href: "/me/blocks" }] : []),
  { icon: IconFlag, label: "举报记录", href: "/me/reports" },
  { icon: IconHelp, label: "帮助与反馈", href: "/help" },
  ...(isAdmin ? [{ icon: IconShield, label: "运营后台", href: "/admin" }] : []),
];

const toolRows: Row[] = [
  { icon: IconSpark, label: "小乐模型助手", href: "/agent" },
  { icon: IconWrench, label: "模型工具箱", href: "/tools" },
];

export default function MePage() {
  const router = useRouter();
  const { user, loggedOut, ready, refresh } = useAuth();
  const toast = useToast();

  /* 统计（笔记 / 粉丝 / 关注）与获赞都取服务端真值：null = 尚未取到 → 「—」。
     0 的语义是"真的没有"，闪一下 0 再跳成真值会让人以为数据错了。 */
  const [stats, setStats] = useState<User["stats"] | null>(null);
  const [likes, setLikes] = useState<number | null>(null);
  const [parts, setParts] = useState<ModPart[] | null>(null);

  useEffect(() => {
    const id = user?.id;
    if (!id) return;
    let live = true;
    void getUserStats(id).then((s) => {
      if (live) setStats(s);
    });
    void getPostsByAuthor(id).then((notes) => {
      if (live) setLikes(notes.reduce((sum, note) => sum + (note.likes ?? 0), 0));
    });
    return () => {
      live = false;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || !featureFlags.modPartsIndex) return;
    let live = true;
    void listMyModParts().then((list) => {
      if (live) setParts(list);
    });
    return () => {
      live = false;
    };
  }, [user?.id]);

  const publishedCount = parts ? parts.filter((part) => part.status === "published").length : null;
  const draftCount = parts ? parts.filter((part) => (part.status ?? "draft") === "draft").length : null;

  const onLogout = () => {
    if (window.confirm("确定退出登录吗？未发布的草稿会保留在本机。")) {
      logout();
      toast.show("已退出登录", "success");
      router.push("/");
    }
  };

  const renderRows = (rows: Row[], title: string) => (
    <section className="lm-col" style={{ gap: 8 }}>
      <h2 className="lm-section-title">{title}</h2>
      <div className="lm-panel">
        {rows.map((row, index) => (
          <div key={row.label}>
            {index > 0 ? <div className="lm-panel__divider" /> : null}
            <Link href={row.href} className="lm-list-item">
              <span className="lm-list-item__icon" aria-hidden>
                <row.icon size={19} strokeWidth={1.7} />
              </span>
              <span className="lm-list-item__main">{row.label}</span>
              {row.extra ? <span className="lm-meta">{row.extra}</span> : null}
              <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
                <IconChevronRight size={15} strokeWidth={2} />
              </span>
            </Link>
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <>
      <TopBar title="我的" />
      <div className="lm-page lm-col lm-me" style={{ gap: 20, maxWidth: 720 }}>
        {loggedOut ? (
          <LoginPrompt title="登录后查看「我的」" />
        ) : !ready ? (
          <SkeletonRows count={4} />
        ) : !user ? (
          <ErrorBox desc="个人资料加载失败，本地草稿不受影响" onRetry={() => void refresh()} />
        ) : (
          <>
            {/* ① 资料：头像/昵称进公开主页，编辑资料另有显式入口 */}
            <section className="lm-me__identity" aria-label="个人资料">
              <div className="lm-row" style={{ gap: 14 }}>
                <Link
                  href={`/u/${encodeURIComponent(user.handle)}`}
                  className="lm-me__avatar"
                  aria-label="查看公开主页"
                >
                  <Cover cover={user.avatar} height={64} artSize={30} />
                </Link>
                <div className="lm-col" style={{ gap: 2, minWidth: 0 }}>
                  <Link href={`/u/${encodeURIComponent(user.handle)}`} className="lm-me__name">
                    {user.name}
                  </Link>
                  <span className="lm-meta">LEMO号：{user.handle}</span>
                  {user.bio ? (
                    <span className="lm-muted lm-ellipsis-1" style={{ fontSize: 13 }}>{user.bio}</span>
                  ) : null}
                </div>
                <Link
                  href="/me/edit"
                  className="lm-btn lm-btn--secondary lm-btn--sm"
                  style={{ marginLeft: "auto", alignSelf: "center", flex: "none" }}
                >
                  编辑资料
                </Link>
              </div>

              {/* ② 真实统计：加载中「—」，不拿 0 冒充 */}
              <div className="lm-me__stats">
                {[
                  { label: "笔记", value: stats ? formatCount(stats.posts) : "—" },
                  { label: "粉丝", value: stats ? formatCount(stats.followers) : "—", href: "/me/follows?tab=followers" },
                  { label: "关注", value: stats ? formatCount(stats.following ?? 0) : "—", href: "/me/follows?tab=following" },
                  { label: "获赞", value: likes === null ? "—" : formatCount(likes) },
                ].map(({ label, value, href }) => {
                  const content = <><b>{value}</b><span>{label}</span></>;
                  return href ? (
                    <Link key={label} href={href} className="lm-me__stat lm-me__stat-link">{content}</Link>
                  ) : (
                    <span key={label} className="lm-me__stat">{content}</span>
                  );
                })}
              </div>

              {/* ③ 四个快捷入口（指南 13：展柜 / 收藏 / 喜欢 / 消息） */}
              <nav className="lm-me__quick" aria-label="常用入口">
                {QUICK_LINKS.map(({ icon: Icon, label, href }) => (
                  <Link key={href} href={href} className="lm-me__quick-item">
                    <Icon size={24} strokeWidth={1.7} aria-hidden />
                    <span>{label}</span>
                  </Link>
                ))}
              </nav>

              {/* 公开主页入口：头像/昵称已可点，但「能点」不等于「看得出能点」——
                  给一条明写的文字入口，否则用户找不到自己的公开主页（站长反馈同款问题） */}
              <div className="lm-me__public">
                <Link href={`/u/${encodeURIComponent(user.handle)}`} className="lm-me__public-link">
                  查看公开主页 <span aria-hidden>›</span>
                </Link>
                <Link href={`/u/${encodeURIComponent(user.handle)}/cabinet`} className="lm-me__public-link">
                  查看公开展柜 <span aria-hidden>›</span>
                </Link>
              </div>
            </section>

            {/* ④ 创作者中心：投稿与数据集中在这里（功能开关关掉时整块不渲染） */}
            {featureFlags.modPartsIndex ? (
              <section className="lm-me__creator" aria-labelledby="me-creator-title">
                <Link href="/me/parts" className="lm-me__creator-head">
                  <h2 id="me-creator-title">创作者中心</h2>
                  <span className="lm-meta">进入 ›</span>
                </Link>
                <div className="lm-me__creator-metrics">
                  <Link href="/me/parts" className="lm-me__stat">
                    <b>{publishedCount === null ? "—" : formatCount(publishedCount)}</b>
                    <span>已发布</span>
                  </Link>
                  <Link href="/me/drafts" className="lm-me__stat">
                    <b>{draftCount === null ? "—" : formatCount(draftCount)}</b>
                    <span>草稿</span>
                  </Link>
                  <Link href="/me/stats" className="lm-me__stat">
                    {/* 浏览指标尚未接入：显示 — 并标注，不拿作品数冒充 */}
                    <b aria-label="浏览统计未接入">—</b>
                    <span>近期浏览</span>
                  </Link>
                </div>
                {parts && parts.length === 0 ? (
                  <Link href="/publish/mod-part" className="lm-me__creator-empty">
                    还没有作品，发布第一件改件 ›
                  </Link>
                ) : null}
                <div className="lm-me__creator-rows lm-panel">
                  <Link href="/me/posts" className="lm-list-item">
                    <span className="lm-list-item__icon" aria-hidden><IconFileText size={19} strokeWidth={1.7} /></span>
                    <span className="lm-list-item__main">我的笔记</span>
                    <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
                      <IconChevronRight size={15} strokeWidth={2} />
                    </span>
                  </Link>
                  <div className="lm-panel__divider" />
                  <Link href="/me/drafts" className="lm-list-item">
                    <span className="lm-list-item__icon" aria-hidden><IconArchive size={19} strokeWidth={1.7} /></span>
                    <span className="lm-list-item__main">草稿箱</span>
                    {draftCount !== null && draftCount > 0 ? <span className="lm-meta">{draftCount}›</span> : null}
                    <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
                      <IconChevronRight size={15} strokeWidth={2} />
                    </span>
                  </Link>
                </div>
              </section>
            ) : null}

            {/* ⑤ 账号与隐私（低频操作靠后） */}
            {renderRows(accountRows(Boolean(user.isAdmin)), "账号与隐私")}

            {/* ⑥ 小乐与工具 */}
            {renderRows(toolRows, "小乐与工具")}

            <Button variant="danger" block onClick={onLogout}>
              退出登录
            </Button>
          </>
        )}
      </div>
    </>
  );
}
