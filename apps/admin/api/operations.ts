import { requireRemote } from "./shared";
import { listRows } from "../host/records";

/** B7 运维观测痕（ops_snapshots，仅管理员）：observe/drill/cdn 三类，新在前 */
export interface OpsSnapshotRow {
  id: string;
  kind: "observe" | "drill" | "cdn";
  sha: string;
  payload: Record<string, unknown>;
  created?: string;
}

export async function listOpsSnapshots(limit = 20): Promise<OpsSnapshotRow[]> {
  await requireRemote();
  const rows = await listRows("ops_snapshots", "", "-created");
  return rows.slice(0, limit).map((r) => ({
    id: String(r.id ?? ""),
    kind: (r.kind as OpsSnapshotRow["kind"]) ?? "observe",
    sha: String(r.sha ?? ""),
    payload: (r.payload as Record<string, unknown>) ?? {},
    created: typeof r.created === "string" ? r.created : undefined,
  }));
}
