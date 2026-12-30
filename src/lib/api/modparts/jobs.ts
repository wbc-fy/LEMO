import type { ModJobSummary } from "@lemo/mod-parts/jobs";
export * from "@lemo/mod-parts/jobs";
import { businessApi } from "@/lib/edition/business";
import { pb, persistedToken } from "../../pocketbase";
import { apiConfig } from "../../config";

export interface ModJobBrief {
  partId: string;
  status: string;
  originalBytes: number;
}

export async function listMyUploadJobs(): Promise<ModJobBrief[]> {
  return (await loadMyUploadJobs()) ?? [];
}

export async function loadMyUploadJobs(): Promise<ModJobBrief[] | null> {
  const token = pb().authStore.token || persistedToken();
  if (!token) return null;
  try {
    const res = await fetch(businessApi("/api/mod-parts/job-status?mode=history"), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    const body = await res.json() as { jobs?: ModJobBrief[] };
    return Array.isArray(body.jobs) ? body.jobs : null;
  } catch {
    return null;
  }
}

/** 本人（或管理员全量）加工摘要：服务端映射，浏览器拿不到 error 原文与对象键。 */
export async function fetchJobSummaries(partId?: string): Promise<ModJobSummary[]> {
  return (await loadJobSummaries(partId)) ?? [];
}

export async function loadJobSummaries(partId?: string): Promise<ModJobSummary[] | null> {
  const token = pb().authStore.token || persistedToken();
  if (!token) return null;
  try {
    const qs = partId ? `?partId=${encodeURIComponent(partId)}` : "";
    const res = await fetch(businessApi(`/api/mod-parts/job-status${qs}`), { headers: { Authorization: `Bearer ${token}` } });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; summaries?: ModJobSummary[] } | null;
    return res.ok && body?.ok && Array.isArray(body.summaries) ? body.summaries : null;
  } catch {
    return null;
  }
}

/** 运营显式重试（管理员/超管；hook 去重闸保证重复点只一次有效加工）。失败抛错供面板 toast。 */
export async function retryModJob(jobId: string): Promise<void> {
  const token = pb().authStore.token;
  if (!token) throw new Error("登录状态已失效，请重新登录");
  const res = await fetch(`${apiConfig.pbUrl}/api/lemo/job-retry`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jobId }),
  });
  const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || !j?.ok) throw new Error(j?.error || `重试没生效（${res.status}）`);
}
