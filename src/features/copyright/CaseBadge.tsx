"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { useAuth } from "@/features/auth/useAuth";
import { copyrightRequest, type Inbox, type StrikeHistory } from "@/lib/api/copyright";

export function Limits({ history }: { history: StrikeHistory }) {
  const { count, partsUntil, allUntil } = history;
  const all = allUntil > Date.now();
  const until = all ? allUntil : partsUntil;
  return (
    <p className="lm-meta">
      有效期内核实 {count} 起
      {until > Date.now()
        ? " · 暂停" + (all ? "广场和改件投稿" : "改件投稿") + "至 " + new Date(until).toLocaleString("zh-CN")
        : " · 无投稿限制"}
    </p>
  );
}
export default function CaseBadge({ detail = false, refresh = 0 }: { detail?: boolean; refresh?: number }) {
  const { user } = useAuth();
  const [view, setView] = useState<{ id: string; data: Inbox }>();
  const [failed, setFailed] = useState(false);
  const id = user?.id;
  useEffect(() => {
    if (!id) return;
    let alive = true;
    async function load() {
      if (document.hidden || !id) return;
      try {
        const data = await copyrightRequest<Inbox>({ action: "inbox" });
        if (alive) {
          setView({ id, data });
          setFailed(false);
        }
      } catch {
        if (alive) setFailed(true);
      }
    }
    void load();
    const timer = setInterval(load, 120000);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [id, refresh]);
  if (!id) return null;
  const data = view?.id === id ? view.data : null;
  if (!data) return failed ? <Link href="/copyright">版权提醒暂不可用，进入版权中心</Link> : null;
  const unread = data.notices.filter((n) => !n.seen).length;
  if (!detail && !unread && !data.pending && !data.files && !user?.isAdmin) return null;
  return (
    <section className="lm-auth__field lm-flow-wrap" aria-label="版权提醒">
      <Link href="/copyright" className="lm-product-link">
        版权通知{" "}
        {unread > 0 && (
          <strong className="lm-badge" style={{ color: "var(--lemo-danger, #bd2949)" }}>
            ● {unread} 条未读
          </strong>
        )}
        {user?.isAdmin && (
          <span>
            {" "}
            · 待办 {data.pending} · 逾期 {data.overdue}
          </span>
        )}
      </Link>
      {data.files > 0 && (
        <Link href={user?.isAdmin ? "/copyright" : "/me/parts"}>{data.files} 件改件需复核或补授权</Link>
      )}
      {detail && (
        <>
          <Limits history={data.history} />
          {data.notices.length > 0 && (
            <details>
              <summary>最近 20 条系统通知</summary>
              {data.notices.map((n) => (
                <p key={n.seq}>
                  {new Date(n.created).toLocaleString("zh-CN")} · {n.message} · {n.caseId}
                </p>
              ))}
              {unread > 0 && (
                <Button
                  type="button"
                  variant="soft"
                  onClick={async () => {
                    try {
                      await copyrightRequest({ action: "seen", seq: data.notices[0].seq });
                      setView({ id, data: { ...data, notices: data.notices.map((n) => ({ ...n, seen: 1 })) } });
                    } catch {
                      setFailed(true);
                    }
                  }}
                >
                  标为已读
                </Button>
              )}
            </details>
          )}
          {failed && <p role="alert">提醒刷新失败，请稍后重试。</p>}
        </>
      )}
    </section>
  );
}
