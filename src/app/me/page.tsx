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
  href?: string;          // 有 href → 跳转；无 → 演示提示
  danger?: boolean;
}

/** 内容管理组：四项均已接通真实路由——我的帖子按 authorId 查服务端（/me/posts）；
 *  草稿箱列本机表单草稿（/me/drafts，本地优先设计，与后端无关）。
 *  公开主页 href 按当前登录用户 handle 动态生成（不再硬编码 /u/suzaku）。 */
const contentMenus = (handle: string): MenuItem[] => [
  { icon: IconGlobe, label: "我的公开主页", href: `/u/${handle}` },
  { icon: IconCabinet, label: "我的展柜", href: "/cabinet" },
  { icon: IconFileText, label: "我的帖子", href: "/me/posts" },
  { icon: IconArchive, label: "草稿箱", href: "/me/drafts" },
];

/** 小乐与工具：桌宠可被用户收起，入口不能跟着消失（2026-12-02 体验批） */
const agentMenus = (): MenuItem[] => [
  { icon: IconSpark, label: "小乐模型助手", href: "/agent" },
  { icon: IconWrench, label: "模型工具箱", href: "/tools" },
];

/** 互动组：收藏/喜欢读本机互动存储（/me/favorites、/me/likes），消息通知独立路由；
 *  关注与粉丝批次4 接通真实路由（/me/follows，follows 集合）。
 *  批次12 函数化：flag 门控插「私信」（/messages，信封图标）与「黑名单」
 *  （/me/blocks，禁止图标）两项——v1 菜单项不带计数（红点集中首页信封，
 *  Q4 可分离拍板）；flag=false 两项整体消失，直访路由另有空态兜底。 */
const socialMenus = (): MenuItem[] => [
  ...(featureFlags.privateMessages
    ? [{ icon: IconMail, label: "私信", href: "/messages" }]
    : []),
  { icon: IconStar, label: "我的收藏", href: "/me/favorites" },
  { icon: IconHeart, label: "我的喜欢", href: "/me/likes" },
  { icon: IconUsers, label: "关注与粉丝", href: "/me/follows" },
  ...(featureFlags.modPartsIndex
    ? [
        { icon: IconWrench, label: "我的投稿", href: "/me/parts" },
        { icon: IconArrowUp, label: "我的数据", href: "/me/stats" },
      ]
    : []),
  { icon: IconBell, label: "消息通知", href: "/notifications" },
  ...(featureFlags.privateMessages
    ? [{ icon: IconBan, label: "黑名单", href: "/me/blocks" }]
    : []),
];

/** 更多设置组：举报记录已接真实路由（/me/reports，批次6③：本人提交的举报与
 *  处置状态，reports 集合服务端只放行本人行）；「账号与隐私设置」批次10 接通
 *  /me/edit（资料编辑骨架，密码/隐私项等独立设置页仍在 backlog）；
 *  「帮助与反馈」2026-12-02 接通 /help：移动端备案公示（ICP + 公安）随页脚一起
 *  搬进该页「备案信息」一节，菜单项不再走"开发中"提示。
 *  批次7：isAdmin=true 时置顶插入「运营后台」入口（/admin 中文运营面板）。
 *  ⚠️ authStore 快照语义：user 是登录时的快照——登录后才被标记为管理员的账号
 *  需重新登录入口才显示；直访 /admin 不受影响（页内是服务端实时探针，
 *  准入与撤权均以 DB 实时值为准）。举报记录图标改 IconFlag（IconShield 让位
 *  给运营后台，语义也更准）。 */
const settingMenus = (isAdmin: boolean): MenuItem[] => [
  ...(isAdmin ? [{ icon: IconShield, label: "运营后台", href: "/admin" }] : []),
  { icon: IconSliders, label: "账号与隐私设置", href: "/me/edit" },
  { icon: IconFlag, label: "我的举报记录", href: "/me/reports" },
  { icon: IconHelp, label: "帮助与反馈", href: "/help" },
];

export default function MePage() {
  const router = useRouter();
  const { user, loggedOut, ready, refresh } = useAuth();
  const [notifyEnabled, setNotifyEnabled] = useState(true); // 演示用通知开关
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

  /** 尚未开发的功能统一给出清晰反馈，而不是无响应 */
  const onMenuClick = (item: MenuItem) => {
    if (!item.href) toast.show(`「${item.label}」功能开发中，敬请期待`, "info");
  };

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

  /** 菜单组通用渲染：有 href → Link 跳转；无 → button + onMenuClick 演示提示；
   *  两分支 DOM 结构刻意保持一致（仅标签不同），视觉与触控目标零差异 */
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
      <TopBar />
      <div className="lm-page lm-col" style={{ gap: 20, maxWidth: 720 }}>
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
                  <span style={{ fontSize: 20, fontWeight: 700 }}>{user.name}</span>
                  <span className="lm-meta">LEMO号：{user.handle}</span>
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

            {renderMenu(socialMenus(), "互动")}
            {renderMenu(contentMenus(user.handle), "内容")}
            {renderMenu(agentMenus(), "小乐与工具")}

            {/* 设置区：通知开关（演示本地状态） */}
            <section className="lm-col" style={{ gap: 8 }}>
              <h2 className="lm-section-title">设置</h2>
              <div className="lm-panel">
                <div className="lm-list-item" style={{ cursor: "default" }}>
                  <span className="lm-list-item__icon" aria-hidden>
                    <IconBell size={19} strokeWidth={1.7} />
                  </span>
                  <span className="lm-list-item__main">站内基础通知</span>
                  {/* iOS 式拨动开关（自绘，几何关系如下）：
                   * 轨道 48×28 + borderRadius 999 成药丸形；
                   * 圆点 22 = 28 − 3×2（上下各留 3px 轨道边），top: 3 即垂直居中；
                   * left 关态 3 = 左边距，开态 23 = 48 − 22 − 3（右边距对称）。
                   * 改尺寸时四个数须按上述公式联动，否则圆点出框。 */}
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

            {renderMenu(settingMenus(Boolean(user.isAdmin)), "更多设置")}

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
