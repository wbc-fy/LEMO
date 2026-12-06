/** 转发会话给 PB 的任务摘要接口，权限与字段白名单由数据源执行。 */
import { NextResponse } from "next/server";

import { apiConfig } from "@/lib/config";
import { mapJobSummary } from "@/lib/api/modparts";
import { rateLimitResponse } from "@/lib/server/rateLimit";

export async function GET(req: Request) {
  const limited = rateLimitResponse(req, "mod-job-status", 120, 60_000);
  if (limited) return limited;
  const auth = req.headers.get("authorization");
  if (!auth) return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const history = params.get("mode") === "history";
  const pbBase = process.env.LEMO_PB_SERVER_URL ?? apiConfig.pbUrl;
  let res: Response;
  try {
    res = await fetch(`${pbBase}/api/lemo/job-status?${params}`, {
      headers: { authorization: auth },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json({ ok: false, error: "后端暂不可达，稍后再试" }, { status: 503 });
  }
  if (res.status === 401) return NextResponse.json({ ok: false, error: "登录状态已失效，请重新登录" }, { status: 401 });
  if (!res.ok) return NextResponse.json({ ok: false, error: "任务列表读不到" }, { status: res.status });
  const body = (await res.json().catch(() => null)) as { items?: Record<string, unknown>[] } | null;
  if (!Array.isArray(body?.items)) {
    return NextResponse.json({ ok: false, error: "任务列表数据无效" }, { status: 502 });
  }
  return NextResponse.json(history
    ? { ok: true, jobs: body.items }
    : { ok: true, summaries: body.items.map(mapJobSummary) });
}
