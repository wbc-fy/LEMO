/**
 * ============================================================
 * 乐模 LEMO —— 加工状态作者可读摘要（B2，ROADMAP 批 1）
 *   GET /api/mod-parts/job-status[?partId=…]
 * ============================================================
 * 服务端映射层：upload_jobs 的 error 原文与 inputKey/outputKey 是内部信息
 * （ roadmap：私有对象键、签名和内部错误留在服务端），浏览器只拿
 * status/stageLabel/failKind/nextStep/attempts/updated。
 * 可见性委托 PB 规则（listRule = ownerId 本人 || admin）：Bearer 原样转交，
 * 作者拿本人任务、管理员拿全量（运营队列面板同吃这条路由），规则改了这里不用改。
 * 不带 partId = 本人全部任务按 part 取最新一条（-created 首见即最新）。
 */
import { NextResponse } from "next/server";

import { apiConfig } from "@/lib/config";
import { mapJobSummary, type ModJobSummary } from "@/lib/api/modparts";

function pbBase(): string {
  return process.env.LEMO_PB_SERVER_URL ?? apiConfig.pbUrl;
}

export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!auth) return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });
  const partId = (new URL(req.url).searchParams.get("partId") ?? "").trim();
  const filter = partId ? `partId="${partId.replace(/"/g, "")}"` : "";
  let res: Response;
  try {
    res = await fetch(
      `${pbBase()}/api/collections/upload_jobs/records?perPage=100&sort=-created${filter ? `&filter=${encodeURIComponent(filter)}` : ""}`,
      { headers: { authorization: auth }, signal: AbortSignal.timeout(5000) }
    );
  } catch {
    return NextResponse.json({ ok: false, error: "后端暂不可达，稍后再试" }, { status: 503 });
  }
  if (res.status === 401) return NextResponse.json({ ok: false, error: "登录状态已失效，请重新登录" }, { status: 401 });
  if (!res.ok) return NextResponse.json({ ok: false, error: "任务列表读不到" }, { status: res.status });
  const body = (await res.json().catch(() => null)) as { items?: Record<string, unknown>[] } | null;
  const seen = new Set<string>();
  const summaries: ModJobSummary[] = [];
  for (const row of body?.items ?? []) {
    const pid = String(row.partId ?? "");
    if (!pid || seen.has(pid)) continue;
    seen.add(pid);
    summaries.push(mapJobSummary(row));
  }
  return NextResponse.json({ ok: true, summaries });
}