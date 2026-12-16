import { apiConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

// 就绪探针不暴露内网地址与错误详情，短缓存合并并发探测，故障不拖住页面请求。
let probe: Promise<boolean> | undefined;
let expires = 0;
async function check() {
  if (apiConfig.backend === "mock") return process.env.NODE_ENV !== "production";
  try {
    const response = await fetch(new URL("/api/health", process.env.LEMO_PB_SERVER_URL || apiConfig.pbUrl), {
      signal: AbortSignal.timeout(2200), redirect: "error", cache: "no-store",
    });
    return response.ok && (await response.json()).code === 200;
  } catch { return false; }
}
export async function GET() {
  if (!probe || Date.now() >= expires) {
    expires = Date.now() + 5000;
    probe = check();
  }
  const ready = await probe;
  return Response.json({ ready }, { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
