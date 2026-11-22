"use client";

/** B6/M3 组织认领入口（人工核验、不收费 C3）：登录 → 申请 → 待核验态；
 *  已认领显示认领人标识（服务端 orgs.claimedBy 真相）。 */
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { getMyOrgClaim, submitOrgClaim } from "@/lib/api";
import { persistedUserId } from "@/lib/pocketbase";

export default function ClaimButton({ orgId, claimedBy }: { orgId: string; claimedBy?: string }) {
  const [me, setMe] = useState<string | null>(null);
  const [claim, setClaim] = useState<{ id: string; status: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    const uid = persistedUserId();
    setMe(uid);
    if (uid) getMyOrgClaim(orgId).then(setClaim);
  }, [orgId]);

  if (claimedBy) {
    return <span className="lm-badge lm-badge--success">已人工认领</span>;
  }
  if (!me) return <span className="lm-meta">登录后可申请认领该组织</span>;
  if (claim?.status === "pending") return <span className="lm-badge lm-badge--warning">认领待核验</span>;
  if (claim?.status === "approved") return <span className="lm-badge lm-badge--success">已人工认领</span>;
  return (
    <Button
      size="sm"
      variant="soft"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        const r = await submitOrgClaim(orgId, "");
        setBusy(false);
        if (r.ok) {
          setClaim({ id: "", status: "pending" });
          toast.show("认领申请已提交，等待人工核验", "success");
        } else toast.show(r.error || "提交失败", "error");
      }}
    >
      申请认领
    </Button>
  );
}
