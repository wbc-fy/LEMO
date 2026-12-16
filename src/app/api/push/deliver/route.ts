import { createHash, timingSafeEqual } from "node:crypto";
import { deliver, pushConfig } from "@/lib/server/webPush";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const hash = (value: string) => createHash("sha256").update(value).digest();

export function GET() {
  return Response.json({ publicKey: pushConfig()?.publicKey ?? "" }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const config = pushConfig();
  if (!config || !timingSafeEqual(hash(req.headers.get("X-Lemo-Push") || ""), hash(config.secret)))
    return new Response(null, { status: 403 });
  const data = await req.json().catch(() => null);
  if (!Array.isArray(data?.jobs) || data.jobs.length > 30 ||
    !data.jobs.every((job: { id?: string }) => typeof job?.id === "string" && /^[a-z0-9]{15}$/i.test(job.id)))
    return new Response(null, { status: 400 });
  const jobs: { id: string; endpoint: string }[] = data.jobs;
  const results = await Promise.all(jobs.map(async job => [job.id, await deliver(job.endpoint, config)]));
  return Response.json({ results: Object.fromEntries(results) });
}
