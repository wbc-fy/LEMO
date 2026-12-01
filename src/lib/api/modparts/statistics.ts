import { pb, persistedToken } from "../../pocketbase";
import { apiConfig } from "../../config";

/* ---------- B4 看板服务端汇总（路由 /api/lemo/mod-stats；权限与口径在服务端） ---------- */
export interface ModStatsPartRow {
  partId: string;
  title: string;
  jumpPersons: number;
  jumpTotal: number;
  dlPersons: number;
  dlTotal: number;
  expOpenPersons: number;
  expDonePersons: number;
}

export interface ModStatsSummary {
  ok: boolean;
  authorId: string;
  from: string;
  to: string;
  /** 该作者全局最早事件日（不受 range 限制）；空 = 从未采集 → 零是诚实零 */
  earliestDay: string;
  truncated: boolean;
  kinds: Record<"jump" | "download" | "experience_open" | "experience", { persons: number; total: number }>;
  parts: ModStatsPartRow[];
  days?: { day: string; jumpTotal: number; downloadTotal: number; experienceOpenTotal: number }[];
}

/** 区间汇总（from/to = YYYY-MM-DD UTC 自然日闭区间；空 = 全历史）。失败 null → 看板重试态。 */
export async function fetchModStats(
  opts: { from?: string; to?: string; partId?: string; authorId?: string } = {}
): Promise<ModStatsSummary | null> {
  const token = pb().authStore.token || persistedToken();
  if (!token) return null;
  try {
    const res = await fetch(`${apiConfig.pbUrl}/api/lemo/mod-stats`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(opts),
    });
    const body = (await res.json().catch(() => null)) as ModStatsSummary | null;
    return body?.ok ? body : null;
  } catch {
    return null;
  }
}
