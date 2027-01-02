"use client";

import { capabilities } from "@/lib/edition/capabilities";
import { AppEntry } from "@/features/pwa/WebApp";

import { navigateFromLayer } from "@/components/ui/useBackLayer";

/**
 * 我（一级入口，路由 /me）—— 按 V3.1 指南 13「个人中心」重排结构。
 *
 * 结构（自上而下，与指南一致）：
 *   资料（头像 / 昵称 / LEMO 号 / 简介 / 编辑资料）
 *   → 真实统计（笔记 / 粉丝 / 关注 / 获赞；加载中显示「—」不用 0 冒充）
 *   → 四个快捷入口（展柜 / 收藏 / 喜欢 / 消息）
 *   → 创作者中心（已发布 / 草稿 / 近期浏览 + 我的笔记、草稿箱入口；按功能开关）
 *   → 账号与隐私（ 黑名单 / 举报记录 / 帮助与反馈；运营后台仅管理员）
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
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import GrowthCard from "@/features/profile/GrowthCard";
import TopBar from "@/components/ui/TopBar";
import Sheet from "@/components/ui/Sheet";
import RecentShelf from "./RecentShelf";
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
  IconBell,
  IconHeart,
  IconHelp,
  IconInfo,
  IconMail,
  IconGear,
  IconShield,
  IconShop,
  IconGrid,
  IconSpark,
  IconStar,
  IconWrench,
  type IconProps,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getAuthorSummary } from "@/lib/api/posts/authorStats";
import { getUserStats } from "@/lib/api";
import { listMyModParts } from "@/lib/api/modparts";
import { apiConfig, communityEntry, featureFlags } from "@/lib/config";
import { logout } from "@/lib/pocketbase";
import type { ModPart, User } from "@/lib/types";
import { formatCount } from "@/lib/utils";

const QUICK_LINKS: { icon: (p: IconProps) => React.ReactElement; label: string; href: string }[] = [
  { icon: IconCabinet, label: "展柜", href: "/cabinet" },
  { icon: IconStar, label: "收藏", href: "/me/favorites" },
  { icon: IconHeart, label: "喜欢", href: "/me/likes" },
  {
    icon: IconMail,
    label: !capabilities.messageInbox ? "通知" : "消息",
    href: !capabilities.messageInbox ? "/notifications" : "/messages",
  },
];

interface Row {
  icon: (p: IconProps) => React.ReactElement;
  label: string;
  href: string;
  extra?: string;
}

const supportRows: Row[] = [
  { icon: IconShield, label: "隐私与账号", href: "/me/privacy", extra: "搜索记录与注销" },
  { icon: IconInfo, label: "关于乐模", href: "/about", extra: "版本与协议" },
  { icon: IconHelp, label: "版权通知与申辩", href: "/copyright" },
  { icon: IconHelp, label: "帮助与反馈", href: "/help" },
];

const accountRows = (isAdmin: boolean): Row[] => [
  ...(featureFlags.userBlocks ? [{ icon: IconBan, label: "黑名单", href: "/me/blocks" }] : []),
  { icon: IconFlag, label: "举报记录", href: "/me/reports" },
  ...supportRows,
  ...(isAdmin ? [{ icon: IconShield, label: "运营后台", href: "/admin" }] : []),
];

const toolRows: Row[] = [
  { icon: IconGrid, label: "模型资料库", href: "/kits" },
  { icon: IconBell, label: "想买清单与新品追踪", href: "/kits/watch" },
  { icon: IconSpark, label: "小乐模型助手", href: "/agent" },
  { icon: IconWrench, label: "模型工具箱", href: "/tools" },
];

export default function MePage() {
  const router = useRouter();
  const { user, loggedOut, ready, refresh } = useAuth();
  const toast = useToast();
  const [confirmExit,setConfirmExit] = useState(false);
  const exitButton = useRef<HTMLButtonElement>(null);
  const page = useRef<HTMLDivElement>(null);
  // 返回时以入口为准，异步成长记录与最近入柜加载不会逐次累加滚动误差。
  useLayoutEffect(() => {
    const root = page.current;
    if (!ready || !user || !root) return;
    const anchor = history.state?.lemoMeAnchor;
    if (!anchor || anchor.owner !== user.id || anchor.width !== innerWidth) return;
    const link = Array.from(root.querySelectorAll("a")).filter(a => a.href === anchor.href)[anchor.index];
    if (!link) return;
    let frame = 0;
    const adjust = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!link.isConnected || location.pathname !== "/me") return;
        const delta = link.getBoundingClientRect().top - anchor.top;
        if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, behavior: "instant" });
      });
    };
    const observer = new ResizeObserver(adjust);
    observer.observe(root);
    adjust();
    const controller = new AbortController();
    const timer = window.setTimeout(stop, 3500);
    function stop() {
      controller.abort();
      observer.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    }
    for (const type of ["pointerdown", "touchstart", "keydown", "wheel"]) {
      window.addEventListener(type, stop, { capture: true, passive: true, signal: controller.signal });
    }
    return stop;
  }, [ready, user?.id]);

  /* 统计（笔记 / 粉丝 / 关注）与获赞都取服务端真值：null = 尚未取到 → 「—」。
     0 的语义是"真的没有"，闪一下 0 再跳成真值会让人以为数据错了。 */
  const [stats, setStats] = useState<User["stats"] | null>(null);
  const [noteCount, setNoteCount] = useState<number | null>(null);
  const [likes, setLikes] = useState<number | null>(null);
  const [parts, setParts] = useState<ModPart[] | null>(null);

  useEffect(() => {
    const id = user?.id;
    if (!id) return;
    let live = true;
    setStats(null);
    setLikes(null);
    setNoteCount(null);
    if (!capabilities.socialProfile) return;
    void getUserStats(id).then((s) => {
      if (live) setStats(s);
    });
    void getAuthorSummary(id).then((summary) => {
      if (live) {
        setLikes(summary.likes);
        setNoteCount(summary.total);
      }
    }).catch(() => { /* 统计不可用时保留占位 */ });
    return () => {
      live = false;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || !featureFlags.modPartsIndex) return;
    let live = true;
    setParts(null);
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
    setConfirmExit(false);
    const ended = logout();
    if (ended && communityEntry) {
      void ended.then(ok => {
        if (ok) toast.show("已退出登录", "success");
        else toast.show("本机已退出。未能确认 lemo67.net 的会话已结束，共用设备请清除该站的网站数据。", "error");
      });
    } else toast.show("已退出登录", "success");
    navigateFromLayer("/", router);
  };

  // 长菜单和创作区按点击加载，避免滑动时批量下载次级页面。常用入口仍由 Next 预取。
  const renderRows = (rows: Row[], title: string) => (
    <section className="lm-me__group">
      <h2 className="lm-section-title">{title}</h2>
      <div className="lm-panel">
        {rows.some(row => row.href === "/about") && <AppEntry />}
        {rows.map((row, index) => (
          <div key={row.label}>
            {index > 0 ? <div className="lm-panel__divider" /> : null}
            <Link prefetch={false} href={row.href} className="lm-list-item">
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
      <TopBar>
        {user && !loggedOut && <Link className="lm-me__edit" href="/me/edit">编辑资料</Link>}
        <Link className="lm-settings-link" href="/me/settings" aria-label="设置"><IconGear size={22} /></Link>
      </TopBar>
      <div className="lm-page lm-me" ref={page} onClickCapture={event => {
        const link = (event.target as Element).closest("a");
        if (!user || !link || link.target || event.metaKey || event.ctrlKey) return;
        const index = Array.from(event.currentTarget.querySelectorAll("a")).filter(a => a.href === link.href).indexOf(link);
        history.replaceState({ ...history.state, lemoMeAnchor: {
          owner: user.id, width: innerWidth, index, href: link.href, top: link.getBoundingClientRect().top,
        } }, "");
      }}>
        {loggedOut ? (
          <>
            <LoginPrompt title="登录后查看「我的」" />
            {renderRows(supportRows, "服务与支持")}
          </>
        ) : !ready ? (
          <div className="lm-me__loading" role="status" aria-label="正在加载个人资料">
            <SkeletonRows count={1} />
            <div className="lm-me__stats">{[1,2,3,4].map(i=><span key={i} className="lm-skel" />)}</div>
            <SkeletonRows count={3} />
          </div>
        ) : !user ? (
          <>
            <ErrorBox desc="个人资料加载失败，本地草稿不受影响" onRetry={() => void refresh()} />
            {renderRows(supportRows, "服务与支持")}
          </>
        ) : (
          <>
            <div className="lm-me__profile">
            {/* ① 资料：头像/昵称进公开主页，编辑资料另有显式入口 */}
            <section className="lm-me__identity" aria-label="个人资料">
              <div className="lm-me__intro">
                <Link
                  href={`/u/${encodeURIComponent(user.handle)}`}
                  className="lm-me__avatar"
                  aria-label="查看公开主页"
                >
                  <Cover cover={user.avatar} height={64} artSize={30} />
                </Link>
                <div className="lm-me__info">
                  <Link href={`/u/${encodeURIComponent(user.handle)}`} className="lm-me__name">
                    {user.name}
                  </Link>
                  <span className="lm-meta">LEMO号：{user.handle}</span>
                </div>
                <Link href={`/u/${encodeURIComponent(user.handle)}`} className="lm-me__public-link">
                  查看公开主页 <IconChevronRight size={14} />
                </Link>
              </div>

              {user.bio && <p className="lm-me__bio lm-ellipsis-2">{user.bio}</p>}
              {/* ② 真实统计：加载中「—」，不拿 0 冒充 */}
              {capabilities.socialProfile && <div className="lm-me__stats">
                {[
                  { label: "笔记", value: noteCount == null ? "—" : formatCount(noteCount), href: "/me/posts" },
                  { label: "粉丝", value: stats ? formatCount(stats.followers) : "—", href: "/me/follows?tab=followers" },
                  { label: "关注", value: stats ? formatCount(stats.following ?? 0) : "—", href: "/me/follows?tab=following" },
                  { label: "获赞", value: likes === null ? "—" : formatCount(likes) },
                ].map(({ label, value, href }) => {
                  const content = <><b>{value}</b><span>{label}</span></>;
                  return href ? (
                    <Link prefetch={false} key={label} href={href} className="lm-me__stat lm-me__stat-link">{content}</Link>
                  ) : (
                    <span key={label} className="lm-me__stat">{content}</span>
                  );
                })}
              </div>}

              {/* ③ 四个快捷入口（指南 13：展柜 / 收藏 / 喜欢 / 消息） */}
              <nav className="lm-me__quick" aria-label="常用入口">
                {QUICK_LINKS.filter(item => capabilities.socialProfile || ["/cabinet", "/me/favorites", "/notifications"].includes(item.href)).map(({ icon: Icon, label, href }) => (
                  <Link key={href} href={href} className="lm-me__quick-item">
                    <Icon size={24} strokeWidth={1.7} aria-hidden />
                    <span>{label}</span>
                  </Link>
                ))}
              </nav>

            </section>
            {capabilities.socialProfile && apiConfig.backend !== "mock" && <GrowthCard key={"growth-" + user.id} owner={user.id} />}
            <RecentShelf key={user.id} ownerId={user.id} handle={user.handle} />
            </div>
            <div className="lm-me__manage">

            {/* ④ 创作者中心：投稿与数据集中在这里（功能开关关掉时整块不渲染） */}
            {!capabilities.socialProfile && user.isAdmin && <Link className="lm-list-item" href="/publish/mod-part">发布改件</Link>}
            {capabilities.socialProfile && featureFlags.modPartsIndex ? (
              <section className="lm-me__creator" aria-labelledby="me-creator-title">
                <Link prefetch={false} href="/me/parts" className="lm-me__creator-head">
                  <h2 id="me-creator-title">创作者中心</h2>
                  <span className="lm-meta">管理改件 <IconChevronRight size={14} /></span>
                </Link>
                {parts?.length === 0 ? (
                  <div className="lm-me__starter">
                    <Link prefetch={false} href="/publish/mod-part" className="lm-me__creator-empty">
                      <IconWrench size={16} />发布第一件改件
                    </Link>
                    <Link prefetch={false} href="/me/stats" className="lm-me__creator-empty">创作数据 <IconChevronRight size={14}/></Link>
                  </div>
                ) : <div className="lm-me__creator-metrics">
                  <Link prefetch={false} href="/me/parts?status=published" className="lm-me__stat">
                    <b>{publishedCount === null ? "—" : formatCount(publishedCount)}</b>
                    <span>已发布</span>
                  </Link>
                  <Link prefetch={false} href="/me/parts?status=draft" className="lm-me__stat">
                    <b>{draftCount === null ? "—" : formatCount(draftCount)}</b>
                    <span>改件草稿</span>
                  </Link>
                  <Link prefetch={false} href="/me/stats" className="lm-me__stat">
                    <IconGrid size={20} />
                    <span>创作数据</span>
                  </Link>
                </div>}
                <div className="lm-me__creator-rows">
                  <Link prefetch={false} href="/me/posts" className="lm-list-item">
                    <span className="lm-list-item__icon" aria-hidden><IconFileText size={19} strokeWidth={1.7} /></span>
                    <span className="lm-list-item__main">我的笔记</span>
                  </Link>
                  <Link prefetch={false} href="/me/drafts" className="lm-list-item">
                    <span className="lm-list-item__icon" aria-hidden><IconArchive size={19} strokeWidth={1.7} /></span>
                    <span className="lm-list-item__main">草稿箱</span>
                  </Link>
                  <Link prefetch={false} href="/me/shops" className="lm-list-item lm-me__creator-shop">
                    <span className="lm-list-item__icon" aria-hidden><IconShop size={19} strokeWidth={1.7} /></span>
                    <span className="lm-list-item__main">我的店铺</span>
                  </Link>
                </div>
              </section>
            ) : null}

            {/* ⑤ 账号与隐私（低频操作靠后） */}
            {renderRows(accountRows(Boolean(user.isAdmin)), "账号与隐私")}

            {/* ⑥ 小乐与工具 */}
            {renderRows(toolRows, "小乐与工具")}

            <button ref={exitButton} type="button" className="lm-me__exit" aria-haspopup="dialog"
              onClick={()=>setConfirmExit(true)}>退出登录</button>
            {confirmExit && <Sheet open title="退出登录？" onClose={()=>setConfirmExit(false)}
              returnFocus={()=>exitButton.current?.focus()}>
              <p className="lm-muted">退出当前账号后，未发布的本地草稿仍会保留在这台设备上。</p>
              <div className="lm-me__confirm">
                <Button variant="secondary" onClick={()=>setConfirmExit(false)}>取消</Button>
                <Button variant="danger" onClick={onLogout}>确认退出</Button>
              </div>
            </Sheet>}
            </div>
          </>
        )}
      </div>
    </>
  );
}
