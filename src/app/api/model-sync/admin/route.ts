import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { apiConfig } from "@/lib/config";
import { bearerFrom } from "@/lib/agent/auth";
import { isLocalPreview } from "@/lib/kitPreviews";
import { localKitPreviews } from "@/app/kits/previews";
import type { SyncReport } from "@/lib/modelSync";

export const dynamic = "force-dynamic";
const mock = process.env.NEXT_PUBLIC_LEMO_BACKEND === "mock";
const dir = resolve(process.env.LEMO_SYNC_DIR || ".model-sync");
const file = resolve(dir, mock ? "mock.json" : "pb.json");

async function authorized(req: Request) {
  if (mock) return process.env.LEMO_LOCAL_SYNC_PANEL === "1" && isLocalPreview(req.headers.get("host") || "", "mock");
  const token = bearerFrom(req);
  if (!token) return false;
  try {
    const base = process.env.LEMO_PB_SERVER_URL ?? apiConfig.pbUrl;
    const res = await fetch(base+"/api/lemo/self-flags", { headers:{ Authorization:"Bearer "+token },
      cache:"no-store", redirect:"error", signal:AbortSignal.timeout(3000) });
    return res.ok && (await res.json()).isAdmin === true;
  } catch { return false; }
}

async function status() {
  let report: SyncReport | null = null;
  try {
    const data = JSON.parse(await readFile(file+".report.json","utf8"));
    if (Array.isArray(data.manufacturers)) report = data;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return new Response(null,{status:503});
  }
  if (mock && report) {
    const previews = await localKitPreviews();
    for (const row of report.manufacturers) row.missing = row.missing.filter(item=>!previews[item.id]);
  }
  const running = !!await stat(file+".lock").catch(()=>null);
  const queued = !!await stat(file+".request").catch(()=>null);
  const covers = await readFile(resolve(dir, "public-covers/cover-status.json"),"utf8")
    .then(raw => JSON.parse(raw)).catch(() => null);
  return Response.json({report,running,queued,covers},{headers:{"Cache-Control":"private, no-store"}});
}

export async function GET(req: Request) {
  if (!await authorized(req)) return new Response(null,{status:403});
  return status();
}

// 只能请求固定任务。常驻进程消费单个标记文件，网页没有执行命令、传 URL 或写库的权限。
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const shared = process.env.NEXT_PUBLIC_LEMO_EDITION === "cn" &&
    process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN === "https://lemo67.net" && origin === "https://lemo67.net";
  if (!origin || (!shared && URL.parse(origin)?.host !== req.headers.get("host")) || req.headers.get("x-lemo-sync") !== "1"
    || !await authorized(req)) return new Response(null,{status:403});
  try {
    await mkdir(dir,{recursive:true});
    if (!await stat(file+".lock").catch(()=>null)) {
      await writeFile(file+".request","sync",{flag:"wx",mode:0o600});
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") return new Response(null,{status:503});
  }
  return status();
}
