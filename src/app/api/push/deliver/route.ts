import { createHash, timingSafeEqual } from "node:crypto";
import { deliverJobs, type DeliveryJob } from "../../../../../services/notification";
import { androidConfig, nativeEndpoint, sendAndroid } from "../../../../../services/notification/androidPush";
import { deliver, pushConfig } from "../../../../../services/notification/webPush";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const hash = (value: string) => createHash("sha256").update(value).digest();

export function GET() {
  return Response.json({ publicKey: pushConfig()?.publicKey ?? "", android: !!androidConfig() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const secret = process.env.LEMO_PUSH_SECRET || "";
  if (secret.length < 32 || !timingSafeEqual(hash(req.headers.get("X-Lemo-Push") || ""), hash(secret)))
    return new Response(null, { status: 403 });
  const size = Number(req.headers.get("content-length"));
  if (!(size > 0 && size <= 65536)) return new Response(null, { status: 413 });
  const data = await req.json().catch(() => null);
  if (!Array.isArray(data?.jobs) || data.jobs.length > 30 ||
    !data.jobs.every((job: { id?: string; endpoint?: unknown }) =>
      typeof job?.endpoint === "string" && typeof job.id === "string" && /^[a-z0-9]{15}$/i.test(job.id)))
    return new Response(null, { status: 400 });
  const jobs: DeliveryJob[] = data.jobs;
  const config = pushConfig();
  const android = androidConfig();
  const results = await deliverJobs(jobs, {
    nativeEndpoint,
    android: endpoint => sendAndroid(endpoint, android),
    web: config ? endpoint => deliver(endpoint, config) : null,
  });
  return Response.json({ results });
}
