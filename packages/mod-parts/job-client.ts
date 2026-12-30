export interface ModJobBrief {
  partId: string;
  status: string;
  originalBytes: number;
}

export function createJobClient<ModJobSummary>({ businessApi, tokenForRead, tokenNow, pbUrl, fetch }: {
  businessApi(path: string): string;
  tokenForRead(): string | null | undefined;
  tokenNow(): string;
  pbUrl(): string;
  fetch: typeof globalThis.fetch;
}) {
  async function listMyUploadJobs(): Promise<ModJobBrief[]> {
    return (await loadMyUploadJobs()) ?? [];
  }

  async function loadMyUploadJobs(): Promise<ModJobBrief[] | null> {
    const token = tokenForRead();
    if (!token) return null;
    try {
      const res = await fetch(businessApi("/api/mod-parts/job-status?mode=history"), {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return null;
      const body = await res.json() as { jobs?: ModJobBrief[] };
      return tokenForRead() === token && Array.isArray(body.jobs) ? body.jobs : null;
    } catch {
      return null;
    }
  }

  /** 本人（或管理员全量）加工摘要：服务端映射，浏览器拿不到 error 原文与对象键。 */
  async function fetchJobSummaries(partId?: string): Promise<ModJobSummary[]> {
    return (await loadJobSummaries(partId)) ?? [];
  }

  async function loadJobSummaries(partId?: string): Promise<ModJobSummary[] | null> {
    const token = tokenForRead();
    if (!token) return null;
    try {
      const qs = partId ? `?partId=${encodeURIComponent(partId)}` : "";
      const res = await fetch(businessApi(`/api/mod-parts/job-status${qs}`), { headers: { Authorization: `Bearer ${token}` } });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; summaries?: ModJobSummary[] } | null;
      return tokenForRead() === token && res.ok && body?.ok && Array.isArray(body.summaries) ? body.summaries : null;
    } catch {
      return null;
    }
  }

  /** 运营显式重试（管理员/超管；hook 去重闸保证重复点只一次有效加工）。失败抛错供面板 toast。 */
  async function retryModJob(jobId: string): Promise<void> {
    const token = tokenNow();
    if (!token) throw new Error("登录状态已失效，请重新登录");
    const res = await fetch(`${pbUrl()}/api/lemo/job-retry`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jobId }),
    });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (tokenNow() !== token) throw new Error("登录状态已变化，请重新进入");
    if (!res.ok || !j?.ok) throw new Error(j?.error || `重试没生效（${res.status}）`);
  }

  return { listMyUploadJobs, loadMyUploadJobs, fetchJobSummaries, loadJobSummaries, retryModJob };
}
