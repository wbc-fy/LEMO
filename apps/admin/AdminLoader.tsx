"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { IconShield } from "@/components/ui/Icons";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useBackLayer } from "@/components/ui/useBackLayer";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import PrivacyRequests from "@/features/reports/PrivacyRequests";
import { SafetyReview } from "@/features/reports/SafetyTickets";
import { GuardianReview } from "@/features/youth/Youth";
import { checkAdmin } from "@/lib/api";
import { sessionUserId } from "@/lib/pocketbase";
import AdminHome from "@/features/admin/AdminHome";
import { panelTitle, type AdminTab, type AdminTarget } from "@/features/admin/adminHomeModel";
import AnnouncementsPanel from "@/features/admin/AnnouncementsPanel";
import ContentPanel from "@/features/admin/ContentPanel";
import JobsPanel from "@/features/admin/JobsPanel";
import OpsPanel from "@/features/admin/OpsPanel";
import AutomationPanel from "@/features/admin/AutomationPanel";
import OrgsPanel from "@/features/admin/OrgsPanel";
import ShopsPanel from "@/features/admin/ShopsPanel";
import OverviewPanel from "@/features/admin/OverviewPanel";
import PatrolPanel from "@/features/admin/PatrolPanel";
import RecyclePanel from "@/features/admin/RecyclePanel";
import ReportsPanel from "@/features/admin/ReportsPanel";
import UsersPanel from "@/features/admin/UsersPanel";
import WordsPanel from "@/features/admin/WordsPanel";

type Probe = "loading" | "admin" | "notAdmin" | "error";

// 身份切换同步卸载上一账号的面板、查询和权限结果，重新读取服务端权限。
export default function AdminLoader() {
  const { loggedOut, ready } = useAuth();
  const header = <TopBar title="运营后台" showBack backHref="/me" />;
  if (loggedOut) return <>{header}<LoginPrompt title="登录后使用运营后台" /></>;
  if (!ready) return <>{header}<SkeletonRows count={4} /></>;
  return <AdminGate key={sessionUserId()} />;
}

function AdminGate() {
  const [probe, setProbe] = useState<Probe>("loading");
  const [seq, setSeq] = useState(0);
  useEffect(() => {
    let active = true;
    setProbe("loading");
    checkAdmin()
      .then(ok => { if (active) setProbe(ok ? "admin" : "notAdmin"); })
      .catch(() => { if (active) setProbe("error"); });
    return () => { active = false; };
  }, [seq]);

  if (probe === "admin") return <Workspace />;
  return (
    <>
      <TopBar title="运营后台" showBack backHref="/me" />
      <div className="lm-page lm-admin-page">
        {probe === "loading" ? <SkeletonRows count={4} /> : probe === "error" ? (
          <ErrorBox title="无法验证管理员身份" desc="请检查网络后重试。"
            onRetry={() => setSeq(s => s + 1)} />
        ) : (
          <section className="lm-panel lm-admin-denied">
            <IconShield size={40} strokeWidth={1.5} aria-hidden />
            <h2>当前账号不是运营管理员</h2>
            <p className="lm-meta">如需访问，请联系管理员。</p>
            <Link href="/me" className="lm-btn lm-btn--primary">返回「我的」</Link>
          </section>
        )}
      </div>
    </>
  );
}

const queues = [
  { key: "reports", label: "举报" }, { key: "tickets", label: "工单" },
  { key: "privacy", label: "个人信息" }, { key: "guardian", label: "监护核验" },
] as const;

function Workspace() {
  const [target, open] = useState<AdminTarget | null>(null);
  const close = () => open(null);
  useBackLayer(target !== null, close);
  const current = target === "resolved" || target === "overdue" ? "reports" : target;
  const panels: Record<AdminTab, ReactNode> = {
    overview: <OverviewPanel />,
    reports: null,
    tickets: <SafetyReview />,
    privacy: <PrivacyRequests admin />,
    guardian: <GuardianReview />,
    words: <WordsPanel />,
    users: <UsersPanel />,
    jobs: <JobsPanel />,
    shops: <ShopsPanel />,
    orgs: <OrgsPanel />,
    ops: <OpsPanel />,
    automation: <AutomationPanel openJobs={() => open("jobs")} />,
    patrol: <PatrolPanel />,
    recycle: <RecyclePanel />,
    content: <ContentPanel />,
    announcements: <AnnouncementsPanel />,
  };
  const reviewing = queues.some(q => q.key === current);
  return (
    <>
      <TopBar showBack backHref="/me" title={current ? panelTitle(current) : "运营后台"}
        backLabel={current ? "返回台账" : undefined}
        canGoBack={() => {
          if (!current) return true;
          close();
          return false;
        }} />
      <div className="lm-admin-workspace">
        <div hidden={!!current} className="lm-admin-scroll">
          <div className="lm-page lm-admin-page">
            <AdminHome visible={!current} onOpen={open} />
          </div>
        </div>
        {reviewing && (
          <nav className="lm-admin-queues" aria-label="审核队列">
            {queues.map(q => (
              <button type="button" key={q.key} aria-pressed={current === q.key}
                onClick={() => { if (current !== q.key) open(q.key); }}>
                {q.label}
              </button>
            ))}
          </nav>
        )}
        {reviewing && <ReportList target={target} visible={current === "reports"} />}
        {current && current !== "reports" && (
          <div key={current} className="lm-admin-scroll">
            <div className="lm-page lm-admin-page lm-adminpanel">{panels[current]}</div>
          </div>
        )}
      </div>
    </>
  );
}

// 切换队列保留举报筛选和阅读位置。工单、隐私申请和监护核验在离开时销毁敏感信息。
function ReportList({ target, visible }: { target: AdminTarget | null; visible: boolean }) {
  const [visited, setVisited] = useState(false);
  if (visible && !visited) setVisited(true);
  if (!visible && !visited) return null;
  return (
    <div className="lm-admin-scroll" hidden={!visible}>
      <div className="lm-page lm-admin-page lm-adminpanel">
        <ReportsPanel overdueOnly={target === "overdue"} completed={target === "resolved"} />
      </div>
    </div>
  );
}
