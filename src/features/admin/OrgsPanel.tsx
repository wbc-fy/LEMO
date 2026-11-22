"use client";

/** B6/M3 人工认领核验：申请队列 → 批准（claimedBy 落位）/驳回；认证不收费（C3）。 */
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { getOrgs, listOrgClaims, setOrgClaimStatus, type OrgClaimRow } from "@/lib/api";
import type { Organization } from "@/lib/types";

export default function OrgsPanel() {
  const [claims, setClaims] = useState<OrgClaimRow[] | null>(null);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setError("");
    try {
      const [c, o] = await Promise.all([listOrgClaims(), getOrgs()]);
      setClaims(c);
      setOrgs(o);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
      setClaims(null);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const decide = async (c: OrgClaimRow, status: "approved" | "rejected") => {
    setBusyId(c.id);
    try {
      await setOrgClaimStatus(c.id, status);
      setClaims((list) => list?.map((x) => (x.id === c.id ? { ...x, status } : x)) ?? null);
      toast.show(status === "approved" ? "已批准认领（组织页显示认领人）" : "已驳回", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "操作失败", "error", () => void decide(c, status));
    } finally {
      setBusyId(null);
    }
  };

  const orgName = (id: string) => orgs.find((o) => o.id === id)?.name ?? id;

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta" style={{ margin: 0 }}>
        组织认领申请（人工核验，不收费）：批准后组织认领人落位；驳回留痕可再申请。
      </p>
      {!claims && !error ? (
        <SkeletonRows count={3} />
      ) : error ? (
        <ErrorBox title="认领申请加载失败" desc={error} onRetry={() => void load()} />
      ) : !claims?.length ? (
        <EmptyState text="没有认领申请。" />
      ) : (
        <ul className="lm-col" style={{ gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
          {claims.map((c) => (
            <li key={c.id} className="lm-card lm-card--pad lm-col" style={{ gap: 6 }}>
              <span className="lm-row lm-row--between" style={{ gap: 8 }}>
                <b style={{ fontSize: 14 }}>{orgName(c.orgId)}</b>
                <span className={`lm-badge lm-badge--${c.status === "pending" ? "warning" : c.status === "approved" ? "success" : "neutral"}`}>
                  {c.status === "pending" ? "待核验" : c.status === "approved" ? "已批准" : "已驳回"}
                </span>
              </span>
              <span className="lm-meta">申请人 {c.userId}{c.note ? ` · 说明：${c.note}` : ""}</span>
              {c.status === "pending" ? (
                <span className="lm-row" style={{ gap: 8 }}>
                  <Button size="sm" variant="secondary" loading={busyId === c.id} disabled={busyId !== null && busyId !== c.id} onClick={() => void decide(c, "approved")}>批准</Button>
                  <Button size="sm" variant="danger" disabled={busyId !== null} onClick={() => void decide(c, "rejected")}>驳回</Button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
