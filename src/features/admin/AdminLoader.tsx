"use client";

/**
 * /admin 门控与面板骨架（批次7）。
 *
 * 门控四态（顺序固定）：
 *   ① loggedOut（远程未登录）→ LoginPrompt；
 *   ② !ready / 探针进行中     → SkeletonRows；
 *   ③ 探针抛错（离线/网络）   → ErrorBox 可重试（**不误判为非管理员**——离线时
 *      checkAdmin 刻意抛错而非返回 false，见 admin.ts 头注释）；
 *   ④ 探针 false             → 非管理员面板（说明 isAdmin 机制与获取路径）；
 *   ⑤ 探针 true              → 值班台（首屏待办 + 可展开的工具分组）。
 *
 * 探针 = checkAdmin()（自读用户记录 isAdmin，服务端权威、读实时 DB、撤权即时
 * 生效——探针 P18 实证）。随会话 uid 变化自动重探（登录/登出/换号）。
 *
 * ⚠️ visited 挂载门：面板只在激活后渲染，但一经渲染就保留在树上（返回台账时
 * 整个 AdminHome 重挂、面板树卸载）；若不设门，首次进页会并发取数。故用
 * visited:Set 记录「激活过的页签」，首次激活才渲染面板真身。
 */
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { IconChevronLeft, IconShield } from "@/components/ui/Icons";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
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

type Probe = "loading" | "admin" | "notAdmin" | "error";

export default function AdminLoader() {
  const { loggedOut, ready } = useAuth();
  /* 会话 uid 作探针依赖：登录/登出/换号都会使其变化 → 自动重探（撤权后重登立即降级） */
  const uid = ready && !loggedOut ? sessionUserId() : null;
  const [probe, setProbe] = useState<Probe>("loading");
  const [seq, setSeq] = useState(0); // ErrorBox 重试触发器
  /* null = 值班台首屏（指南 35 待办优先）；选中任务后进入该面板 */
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

  /* 值班台 → 面板的统一入口（必须在门控 return 之前，否则 hook 顺序会变 → React #310） */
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
        <p className="lm-meta">如需访问，请联系管理员。</p>
        <Link href="/me" className="lm-btn lm-btn--primary" style={{ maxWidth: 240 }}>
          返回「我的」
        </Link>
      </section>
    );
  }

  /* ---- 管理员态：值班台 → 点待办/工具进入对应面板 → 「返回台账」 ---- */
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
