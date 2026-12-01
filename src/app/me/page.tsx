"use client";

/**
 * 我（一级入口 5/5，路由 /me，向小红书看齐）
 * 结构：资料区（头像/昵称/LEMO号/数据行）+ 内容管理 + 互动（收藏/喜欢）+ 设置。
 * 收藏集功能暂时下线：展柜管理入口保留在「内容」菜单中。
 * 客户端会话渲染（useAuth 三态门控）；账号体系与互动/关注数据已接真实后端。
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
  IconBell,
  IconCabinet,
  IconChevronRight,
  IconArrowUp,
  IconFileText,
  IconFlag,
  IconGlobe,
  IconHeart,
  IconMail,
  IconShield,
  IconSliders,
  IconStar,
  IconUsers,
  IconWrench,
  type IconProps,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getUserStats } from "@/lib/api";
import { featureFlags } from "@/lib/config";
import { useInteractions } from "@/lib/interactions";
import { logout } from "@/lib/pocketbase";
import type { User } from "@/lib/types";
import { formatCount } from "@/lib/utils";

/** 菜单项定义（集中管理，方便增删）；图标统一为自绘线性 SVG */
interface MenuItem {
  icon: (p: IconProps) => React.ReactElement;
  label: string;
  href: string;
}

/** 内容管理组：四项均已接通真实路由——我的帖子按 authorId 查服务端（/me/posts）；
 *  草稿箱列本机表单草稿（/me/drafts，本地优先设计，与后端无关）。
 *  公开主页 href 按当前登录用户 handle 动态生成（不再硬编码 /u/suzaku）。 */
const contentMenus = (handle: string): MenuItem[] => [
  { icon: IconGlobe, label: "我的公开主页", href: `/u/${handle}` },
  { icon: IconFileText, label: "我的帖子", href: "/me/posts" },
  { icon: IconArchive, label: "草稿箱", href: "/me/drafts" },
];

/** 互动组：收藏/喜欢读本机互动存储（/me/favorites、/me/likes），消息通知独立路由；
 *  关注与粉丝批次4 接通真实路由（/me/follows，follows 集合）。
 *  批次12 函数化：flag 门控插「私信」（/messages，信封图标）与「黑名单」
 *  （/me/blocks，禁止图标）两项——v1 菜单项不带计数（红点集中首页信封，
 *  Q4 可分离拍板）；flag=false 两项整体消失，直访路由另有空态兜底。 */
const socialMenus = (): MenuItem[] => [
  { icon: IconUsers, label: "关注与粉丝", href: "/me/follows" },
  { icon: IconBell, label: "互动通知", href: "/notifications" },
  ...(featureFlags.privateMessages
    ? [{ icon: IconBan, label: "黑名单", href: "/me/blocks" }]
    : []),
];

const quickLinks = [
  { icon: IconCabinet, label: "展柜", href: "/cabinet" },
  { icon: IconStar, label: "收藏", href: "/me/favorites" },
  { icon: IconHeart, label: "喜欢", href: "/me/likes" },
  { icon: IconMail, label: "消息", href: featureFlags.privateMessages ? "/messages" : "/notifications" },
];

const creatorMenus = [
  { icon: IconWrench, label: "作品管理", href: "/me/parts" },
  { icon: IconArrowUp, label: "作品数据", href: "/me/stats" },
];

/** 更多设置组：举报记录已接真实路由（/me/reports，批次6③：本人提交的举报与
 *  处置状态，reports 集合服务端只放行本人行）；「账号与隐私设置」批次10 接通
 *  /me/edit（资料编辑骨架，密码/隐私项等独立设置页仍在 backlog）；
 *  「帮助与反馈」为尚未开发的产品设置页（无 href），点击提示"开发中"。
 *  批次7：isAdmin=true 时置顶插入「运营后台」入口（/admin 中文运营面板）。
 *  ⚠️ authStore 快照语义：user 是登录时的快照——登录后才被标记为管理员的账号
 *  需重新登录入口才显示；直访 /admin 不受影响（页内是服务端实时探针，
 *  准入与撤权均以 DB 实时值为准）。举报记录图标改 IconFlag（IconShield 让位
 *  给运营后台，语义也更准）。 */
const settingMenus = (isAdmin: boolean): MenuItem[] => [
  ...(isAdmin ? [{ icon: IconShield, label: "运营后台", href: "/admin" }] : []),
  { icon: IconSliders, label: "账号与隐私设置", href: "/me/edit" },
  { icon: IconFlag, label: "我的举报记录", href: "/me/reports" },
];

export default function MePage() {
  const router = useRouter();
  const { user, loggedOut, ready, refresh } = useAuth();
  const { liked, favorited } = useInteractions();
  const toast = useToast();

  /* 本人统计（关注/粉丝/笔记）**由本页显式取**，不再搭 useAuth 的便车：TopBar 是
     每页各自渲染的（root layout 里只有 BottomNav），useAuth 因此每次路由切换都重跑；
     把 getUserStats 挂在它身上 = 每切一页白发 6 条 count 查询，而顶栏只用 user.avatar、
     一个计数都不显示。null = 尚未取到 → 数字位显示「—」，不用 0 冒充加载态
     （0 的语义是"真的没有"，闪一下 0 再跳成真值会让人以为数据错了）。 */
  const [stats, setStats] = useState<User["stats"] | null>(null);
  useEffect(() => {
    const id = user?.id;
    if (!id) return;
    let live = true;
    void getUserStats(id).then((s) => {
      if (live) setStats(s);
    });
    return () => {
      live = false;
    };
  }, [user?.id]);

  /** 退出登录：清 PB 会话（AsyncAuthStore 同步清 localStorage）→ 回首页。
   *  choice 置 out，ensureSession 不再静默重登演示；确认对话框承诺草稿保留本机（本地优先策略）。 */
  const onLogout = () => {
    // 重要/破坏性操作需确认（规范 §04.2 全局交互约束）
    if (window.confirm("确定退出登录吗？未发布的草稿会保留在本机。")) {
      logout();
      toast.show("已退出登录", "success");
      router.push("/");
    }
  };

  const renderMenu = (items: MenuItem[], title: string) => (
    <section className="lm-col" style={{ gap: 8 }}>
      <h2 className="lm-section-title">{title}</h2>
      <div className="lm-panel">
        {items.map((item, i) => (
          <div key={item.label}>
            {i > 0 ? <div className="lm-panel__divider" /> : null}
            <Link href={item.href} className="lm-list-item">
              <span className="lm-list-item__icon" aria-hidden><item.icon size={19} strokeWidth={1.7} /></span>
              <span className="lm-list-item__main">{item.label}</span>
              <IconChevronRight size={15} strokeWidth={2} aria-hidden />
            </Link>
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <>
      <TopBar title="我的" showBack backHref="/cabinet" />
      <div className="lm-page lm-task lm-col lm-col--loose">
        {/* 四态：登出（登录引导）→ 加载（骨架）→ 失败（可重试）→ 正文 */}
        {loggedOut ? (
          <LoginPrompt title="登录后查看「我的」" />
        ) : !ready ? (
          <SkeletonRows count={4} />
        ) : !user ? (
          <ErrorBox desc="个人资料加载失败，本地草稿不受影响" onRetry={() => void refresh()} />
        ) : (
          <>
            {/* 资料区（小红书式：头像 + 昵称 + LEMO号 + 数据行） */}
            <section className="lm-col" style={{ gap: 10 }}>
              <div className="lm-row" style={{ gap: 14 }}>
                {/* 头像点击进编辑资料（批次10 入口修复②；公开主页另有「内容」菜单入口） */}
                <Link href="/me/edit" style={{ width: 64, height: 64, borderRadius: "50%", overflow: "hidden", flex: "none" }} aria-label="编辑资料">
                  <Cover cover={user.avatar} height={64} artSize={30} />
                </Link>
                <div className="lm-col" style={{ gap: 2, minWidth: 0 }}>
                  <h1 className="lm-title lm-ellipsis-2">{user.name}</h1>
                  <Link className="lm-meta lm-ellipsis-1" href={`/u/${encodeURIComponent(user.handle)}`}>@{user.handle}</Link>
                  {/* 性别·地区（批次10；「保密」与缺省不渲染，有值才拼「男 · 上海」） */}
                  {(user.gender && user.gender !== "保密") || user.region ? (
                    <span className="lm-meta">
                      {[user.gender && user.gender !== "保密" ? user.gender : "", user.region ?? ""].filter(Boolean).join(" · ")}
                    </span>
                  ) : null}
                  {user.bio ? <span className="lm-muted lm-ellipsis-1" style={{ fontSize: 13 }}>{user.bio}</span> : null}
                </div>
                {/* 编辑资料按钮（批次10 入口修复②之显式位；与头像点击同路由） */}
                <Link
                  href="/me/edit"
                  className="lm-btn lm-btn--secondary lm-btn--sm"
                  style={{ marginLeft: "auto", alignSelf: "center", flex: "none" }}
                >
                  编辑资料
                </Link>
              </div>
              {/* 数据行：关注 / 粉丝（以上两者 + 笔记来自本页显式取的 stats，加载中显示 —）
                  / 喜欢·收藏（本机真实互动数，实时变化） */}
              <div className="lm-row" style={{ gap: 20 }}>
                <span className="lm-meta">
                  关注 <b style={{ color: "var(--lemo-text)" }}>{stats ? formatCount(stats.following ?? 0) : "—"}</b>
                </span>
                <span className="lm-meta">
                  粉丝 <b style={{ color: "var(--lemo-text)" }}>{stats ? formatCount(stats.followers) : "—"}</b>
                </span>
                <span className="lm-meta">
                  喜欢·收藏 <b style={{ color: "var(--lemo-text)" }}>{formatCount(liked.length + favorited.length)}</b>
                </span>
                <span className="lm-meta">
                  笔记 <b style={{ color: "var(--lemo-text)" }}>{stats ? stats.posts : "—"}</b>
                </span>
              </div>
            </section>

            <nav className="lm-profile-shortcuts" aria-label="常用入口">
              {quickLinks.map(({ icon: Icon, label, href }) => (
                <Link key={href} className="lm-profile-shortcuts__link" href={href}>
                  <Icon size={22} aria-hidden />
                  <span>{label}</span>
                </Link>
              ))}
            </nav>
            {featureFlags.modPartsIndex ? renderMenu(creatorMenus, "创作者中心") : null}
            {renderMenu(contentMenus(user.handle), "内容")}
            {renderMenu(socialMenus(), "互动")}

            {renderMenu(settingMenus(Boolean(user.isAdmin)), "设置")}

            {/* 危险色整宽按钮：与「确认对话框」共同构成破坏性操作双保险（§04.2） */}
            <Button variant="danger" block onClick={onLogout}>
              退出登录
            </Button>

            {/* 页脚：标注当前登录身份（真实账号 / 演示账号），账户体系已接入 */}
            <p className="lm-meta" style={{ textAlign: "center" }}>
              乐模 LEMO · 已登录：{user.handle}
            </p>
          </>
        )}
      </div>
    </>
  );
}
