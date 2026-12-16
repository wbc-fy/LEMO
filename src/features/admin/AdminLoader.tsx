"use client";

/**
 * /admin 门控与页签骨架（批次7）。
 *
 * 门控四态（顺序固定）：
 *   ① loggedOut（远程未登录）→ LoginPrompt；
 *   ② !ready / 探针进行中     → SkeletonRows；
 *   ③ 探针抛错（离线/网络）   → ErrorBox 可重试（**不误判为非管理员**——离线时
 *      checkAdmin 刻意抛错而非返回 false，见 admin.ts 头注释）；
 *   ④ 探针 false             → 非管理员面板（说明 isAdmin 机制与获取路径）；
 *   ⑤ 探针 true              → 八页签管理面板。
 *
 * 探针 = checkAdmin()（自读用户记录 isAdmin，服务端权威、读实时 DB、撤权即时
 * 生效——探针 P18 实证）。随会话 uid 变化自动重探（登录/登出/换号）。
 *
 * ⚠️ visited 挂载门：Tabs 传 panels 走 Radix forceMount——**所有面板常驻挂载**
 * （保滚动位置与状态），若不设门，进页即七路并发取数。故用 visited:Set 记录
 * 「激活过的页签」，首次激活才渲染面板真身；回切时因常驻挂载而保留状态。
 */
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { IconChevronLeft, IconShield } from "@/components/ui/Icons";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import Tabs from "@/components/ui/Tabs";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { checkAdmin } from "@/lib/api";
import AdminHome from "./AdminHome";
import { panelTitle } from "./adminHomeModel";
import { sessionUserId } from "@/lib/pocketbase";
import AnnouncementsPanel from "./AnnouncementsPanel";
import ContentPanel from "./ContentPanel";
import JobsPanel from "./JobsPanel";
import OpsPanel from "./OpsPanel";
import OrgsPanel from "./OrgsPanel";
import ShopsPanel from "./ShopsPanel";
import OverviewPanel from "./OverviewPanel";
import PatrolPanel from "./PatrolPanel";
import RecyclePanel from "./RecyclePanel";
import ReportsPanel from "./ReportsPanel";
import UsersPanel from "./UsersPanel";
import WordsPanel from "./WordsPanel";

/** 十二页签（键序 = 展示序：概览居首，公告居末）。稿件处置紧跟内容巡查——
 *  巡查管线上内容（只 published），处置管已下线内容（回收站/待审），动作可逆性不同；
 *  内容编辑紧跟处置（巡查/处置管状态，内容管展示字段）；加工队列跟用户管理（B2 运营显式重试口） */
const ADMIN_TABS = [
  { key: "overview", label: "概览" },
  { key: "reports", label: "举报处理" },
  { key: "words", label: "敏感词" },
  { key: "users", label: "用户管理" },
  { key: "jobs", label: "加工队列" },
  { key: "shops", label: "店铺外链" },
  { key: "orgs", label: "组织认领" },
  { key: "ops", label: "运维观测" },
  { key: "patrol", label: "内容巡查" },
  { key: "recycle", label: "稿件处置" },
  { key: "content", label: "内容" },
  { key: "announcements", label: "公告" },
];

type Probe = "loading" | "admin" | "notAdmin" | "error";

export default function AdminLoader() {
  const { loggedOut, ready } = useAuth();
  /* 会话 uid 作探针依赖：登录/登出/换号都会使其变化 → 自动重探（撤权后重登立即降级） */
  const uid = ready && !loggedOut ? sessionUserId() : null;
  const [probe, setProbe] = useState<Probe>("loading");
  const [seq, setSeq] = useState(0); // ErrorBox 重试触发器
  /* null = 台账首屏（指南 35 待办优先）；选中任务后进入该面板 */
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [visited, setVisited] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!ready || loggedOut) return;
    let active = true;
    setProbe("loading");
    checkAdmin()
      .then((ok) => { if (active) setProbe(ok ? "admin" : "notAdmin"); })
      .catch(() => { if (active) setProbe("error"); });
    return () => { active = false; };
  }, [ready, loggedOut, uid, seq]);

  /* 台账 → 面板的统一入口（必须在门控 return 之前，否则 hook 顺序会变 → React #310） */
  const [overdue, setOverdue] = useState(false);
  const [completed, setCompleted] = useState(false);
  const openPanel = useCallback((key: string) => {
    setCompleted(key === "resolved");
    setOverdue(key === "overdue");
    const tab = key === "resolved" || key === "overdue" ? "reports" : key;
    setActiveKey(tab);
    setVisited((v) => (v.has(tab) ? v : new Set(v).add(tab)));
  }, []);

  /* ---- 门控四态（hooks 之后统一 return，顺序即优先级） ---- */

  if (loggedOut) return <LoginPrompt title="登录后使用运营后台" />;

  /* 加载态 = 会话未就绪 或 探针未落定（含离线态：checkAdmin 抛错前的短暂窗口，
   * 若放行会瞬间误显「非管理员」面板——probe 初值 loading 必须拦在这里） */
  if (!ready || probe === "loading") return <SkeletonRows count={4} />;

  if (probe === "error") {
    return (
      <ErrorBox
        title="无法验证管理员身份"
        desc="离线或网络异常，身份探针未完成。未验证前不展示任何管理数据；你的账号与内容不受影响。"
        onRetry={() => setSeq((s) => s + 1)}
      />
    );
  }

  if (probe !== "admin") {
    return (
      <section
        className="lm-panel lm-col"
        style={{ gap: 12, padding: 32, alignItems: "center", textAlign: "center" }}
      >
        <span aria-hidden style={{ display: "inline-flex", color: "var(--lemo-text-muted)" }}>
          <IconShield size={40} strokeWidth={1.5} />
        </span>
        <h2 style={{ fontSize: 18, fontWeight: 700 }}>当前账号不是运营管理员</h2>
        <p className="lm-meta" style={{ maxWidth: 440, margin: 0 }}>
          运营后台仅对打上管理员标记（isAdmin）的站内账号开放。获取方式：由站点运营者在服务器
          配置 ADMIN_USER_EMAIL 并执行初始化，或由现有管理员在「用户管理」面板指认。
          被标记后需重新登录，「我的」页面才会显示入口；本页访问始终以服务端实时校验为准，
          撤销权限即时生效。
        </p>
        <Link href="/me" className="lm-btn lm-btn--primary" style={{ maxWidth: 240 }}>
          返回「我的」
        </Link>
      </section>
    );
  }

  /* ---- 管理员态：台账首屏（指南 35）→ 点待办进入对应面板 → 「返回台账」 ---- */
  if (!activeKey) {
    return <AdminHome onOpen={openPanel} />;
  }

  const panels: Record<string, ReactNode> = {
    overview: visited.has("overview") ? <OverviewPanel /> : null,
    reports: visited.has("reports") ? <ReportsPanel overdueOnly={overdue} completed={completed} /> : null,
    words: visited.has("words") ? <WordsPanel /> : null,
    users: visited.has("users") ? <UsersPanel /> : null,
    jobs: visited.has("jobs") ? <JobsPanel /> : null,
    shops: visited.has("shops") ? <ShopsPanel /> : null,
    orgs: visited.has("orgs") ? <OrgsPanel /> : null,
    ops: visited.has("ops") ? <OpsPanel /> : null,
    patrol: visited.has("patrol") ? <PatrolPanel /> : null,
    recycle: visited.has("recycle") ? <RecyclePanel /> : null,
    content: visited.has("content") ? <ContentPanel /> : null,
    announcements: visited.has("announcements") ? <AnnouncementsPanel /> : null,
  };

  return (
    <div className="lm-adminpanel">
      {/* 返回台账：面板内一直是单任务视图，返回入口固定在最上方 */}
      <div className="lm-adminpanel__head">
        <button type="button" className="lm-adminpanel__back" onClick={() => setActiveKey(null)}>
          <IconChevronLeft size={16} strokeWidth={2} aria-hidden />
          返回台账
        </button>
        <span className="lm-adminpanel__title">{panelTitle(activeKey)}</span>
      </div>
      {panels[activeKey] ?? null}
    </div>
  );
}
