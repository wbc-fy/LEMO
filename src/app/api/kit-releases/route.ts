import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { combineReleases, releaseList } from "@/lib/kitReleases";

export const dynamic = "force-dynamic";

// 只读公开事实，访客请求不触发抓取、写入或个性化推送。
export async function GET() {
  const dir = process.env.LEMO_SYNC_DIR || ".model-sync";
  const root = process.env.NEXT_PUBLIC_LEMO_BACKEND === "mock" ? resolve(dir,"mock-facts") :
    process.env.LEMO_KIT_FACTS_DIR || resolve(dir,"kit-facts");
  try {
    const raw = await readFile(resolve(root,"kit-releases.json"),"utf8");
    return Response.json(combineReleases(releaseList.parse(JSON.parse(raw))),{headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return new Response(null,{status:503});
    return Response.json(combineReleases([]),{headers:{"Cache-Control":"no-store"}});
  }
}
