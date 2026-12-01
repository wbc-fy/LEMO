"use client";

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
  IconBell,
  IconCabinet,
  IconChevronRight,
  IconFileText,
  IconFlag,
  IconGear,
  IconHeart,
  IconMail,
  IconShield,
  IconStar,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getPostsByAuthor, getUserStats } from "@/lib/api";
import { fetchModStats, listModPartsPage, listMyModPartsResult } from "@/lib/api/modparts";
import { featureFlags } from "@/lib/config";
import { logout } from "@/lib/pocketbase";
import type { ModPart, User } from "@/lib/types";
import { formatCount } from "@/lib/utils";

const quickLinks = [
  { icon: IconCabinet, label: "展柜", href: "/cabinet" },
  { icon: IconStar, label: "收藏", href: "/me/favorites" },
  { icon: IconHeart, label: "喜欢", href: "/me/likes" },
  { icon: IconMail, label: "消息", href: featureFlags.privateMessages ? "/messages" : "/notifications" },
];

const accountLinks = [
  { icon: IconFileText, label: "我的笔记", href: "/me/posts" },
  { icon: IconArchive, label: "草稿箱", href: "/me/drafts" },
  { icon: IconShield, label: "账号与隐私", href: "/me/edit" },
  { icon: IconBell, label: "互动通知", href: "/notifications" },
  ...(featureFlags.privateMessages ? [{ icon: IconBan, label: "黑名单", href: "/me/blocks" }] : []),
  { icon: IconFlag, label: "我的举报记录", href: "/me/reports" },
];

function DraftAndWorkCounts({ parts, published, recent }: { parts: ModPart[] | null; published?: number; recent?: number }) {
  function count(status: ModPart["status"]) {
    if (!parts) return "—";
    const total = parts.filter((part) => (part.status ?? "draft") === status).length;
    // 投稿管理接口最多返回 100 条。到达上限时只显示已确认的下限。
    return parts.length === 100 ? `≥${formatCount(total)}` : formatCount(total);
  }

  return (
    <div className="lm-v3-creator__metrics">
      <Link href="/me/parts" className="lm-v3-stats__item">
        <b>{published === undefined ? count("published") : formatCount(published)}</b>
        <span>已发布</span>
      </Link>
      <Link href="/me/parts" className="lm-v3-stats__item">
        <b>{count("draft")}</b>
        <span>改件草稿</span>
      </Link>
      <Link href="/me/stats" className="lm-v3-stats__item">
        <b>{recent === undefined ? "—" : formatCount(recent)}</b>
        <span>{recent === undefined ? "作品数据" : "近 7 天体验"}</span>
      </Link>
    </div>
  );
}

export default function MePage() {
  const router = useRouter();
  const { user, loggedOut, ready, refresh, isRemote } = useAuth();
  const toast = useToast();
  const uid = user?.id;
  const [statsSnapshot, setStats] = useState<{ uid: string; data: User["stats"]; likes: number } | null>(null);
  const [partsSnapshot, setParts] = useState<{ uid: string; data: ModPart[] | null; published?: number; recent?: number } | null>(null);
  const stats = statsSnapshot && statsSnapshot.uid === uid ? statsSnapshot.data : null;
  const likes = statsSnapshot?.uid === uid ? statsSnapshot?.likes : undefined;
  const creator = isRemote && partsSnapshot && partsSnapshot.uid === uid ? partsSnapshot : null;

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void Promise.all([getUserStats(uid), getPostsByAuthor(uid)]).then(([data, notes]) => {
      if (active) setStats({ uid, data, likes: notes.reduce((sum, note) => sum + (note.likes ?? 0), 0) });
    });
    return () => {
      active = false;
    };
  }, [uid]);

  useEffect(() => {
    if (!uid || !isRemote || !featureFlags.modPartsIndex) return;
    let active = true;
    const to = new Date();
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - 6);
    void Promise.all([
      listMyModPartsResult(),
      listModPartsPage({ authorId: uid, perPage: 1, strict: true }).catch(() => null),
      fetchModStats({ from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) }),
    ]).then(([parts, page, summary]) => {
      if (active) setParts({
        uid,
        data: parts.data ?? null,
        published: page?.totalItems,
        recent: summary?.truncated ? undefined : summary?.kinds.experience_open.total,
      });
    });
    return () => {
      active = false;
    };
  }, [uid, isRemote]);

  const onLogout = () => {
    if (window.confirm("确定退出登录吗？未发布的草稿会保留在本机。")) {
      logout();
      toast.show("已退出登录", "success");
      router.push("/");
    }
  };

  const personalStats = [
    { label: creator?.published ? "作品" : "笔记", value: creator?.published || stats?.posts, href: creator?.published ? "/me/parts" : "/me/posts" },
    { label: "粉丝", value: stats?.followers, href: "/me/follows?tab=followers" },
    { label: "关注", value: stats?.following, href: "/me/follows" },
    { label: "笔记获赞", value: likes, href: "/me/posts" },
  ];
  const links = user?.isAdmin
    ? [...accountLinks, { icon: IconShield, label: "运营后台", href: "/admin" }]
    : accountLinks;

  return (
    <>
      <TopBar title="我的">
        {user && !loggedOut ? (
          <Link href="/me/edit" className="lm-icon-btn" aria-label="账号与隐私">
            <IconGear size={22} />
          </Link>
        ) : null}
      </TopBar>
      <div className="lm-page lm-task lm-col lm-v3-me lm-v31-me">
        {loggedOut ? (
          <LoginPrompt title="登录后查看「我的」" />
        ) : !ready ? (
          <SkeletonRows count={4} />
        ) : !user ? (
          <ErrorBox desc="个人资料加载失败，本地草稿不受影响" onRetry={() => void refresh()} />
        ) : (
          <>
            <section className="lm-v3-me__identity" aria-label="个人资料">
              <div className="lm-v3-me__identity-row">
                <Link href={`/u/${encodeURIComponent(user.handle)}`} className="lm-v3-me__avatar" aria-label="查看公开主页">
                  <Cover cover={user.avatar} ratio="1-1" artSize={36} />
                </Link>
                <div className="lm-v3-me__name">
                  <Link className="lm-v31-author-name" href={`/u/${encodeURIComponent(user.handle)}`}>
                    <h1 className="lm-title lm-ellipsis-2">{user.name}</h1>
                  </Link>
                  <p className="lm-meta">LEMO 号：{user.handle}</p>
                  {(user.gender && user.gender !== "保密") || user.region ? (
                    <p className="lm-meta">{[user.gender && user.gender !== "保密" ? user.gender : "", user.region].filter(Boolean).join(" · ")}</p>
                  ) : null}
                </div>
                <Link href="/me/edit" className="lm-btn lm-btn--secondary lm-btn--sm lm-v31-pill">编辑资料</Link>
              </div>
              {user.bio ? <p className="lm-v3-identity__bio">{user.bio}</p> : null}
              <div className="lm-v3-stats lm-v3-stats--personal">
                {personalStats.map(({ label, value, href }) => (
                  <Link key={label} href={href} className="lm-v3-stats__item">
                    <b>{value === undefined ? "—" : formatCount(value)}</b>
                    <span>{label}</span>
                  </Link>
                ))}
              </div>
            </section>

            <nav className="lm-profile-shortcuts lm-v3-me__shortcuts" aria-label="常用入口">
              {quickLinks.map(({ icon: Icon, label, href }) => (
                <Link key={href} className="lm-profile-shortcuts__link" href={href}>
                  <Icon size={26} aria-hidden />
                  <span>{label}</span>
                </Link>
              ))}
            </nav>

            {featureFlags.modPartsIndex ? (
              <section className="lm-v3-creator" aria-labelledby="creator-title">
                <Link href="/me/parts" className="lm-v3-creator__head">
                  <h2 id="creator-title">创作者中心</h2>
                  <span className="lm-meta">进入 ›</span>
                </Link>
                {creator?.data?.length === 0 && featureFlags.modPartsUpload ? (
                  <Link className="lm-v31-creator-start" href="/publish/mod-part">发布第一件改件 ›</Link>
                ) : <DraftAndWorkCounts parts={creator?.data ?? null} published={creator?.published} recent={creator?.recent} />}
                {creator?.data?.length === 0 ? <Link className="lm-v31-creator-start" href="/me/stats">作品数据 ›</Link> : null}
              </section>
            ) : null}

            <nav className="lm-v3-me__menu" aria-label="内容与账号">
              {links.map(({ icon: Icon, label, href }) => (
                <Link key={href} href={href} className="lm-list-item">
                  <span className="lm-v31-row-icon"><Icon size={20} aria-hidden /></span>
                  <span className="lm-list-item__main">{label}</span>
                  <IconChevronRight size={16} aria-hidden />
                </Link>
              ))}
            </nav>

            <Button variant="danger" block onClick={onLogout}>退出登录</Button>
          </>
        )}
      </div>
    </>
  );
}
