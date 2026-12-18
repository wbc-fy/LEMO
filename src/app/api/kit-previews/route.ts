import { coverKey, coverPath } from "@/lib/publicKitCovers";
import { resolveModGlbUrl } from "@/lib/modDelivery";
import { listCover } from "@/lib/listCover";
import { kitCovers } from "../../kits/previews";
import { coverBatchSize, coverId, coverSubset } from "@/lib/coverBatch";

export const dynamic = "force-dynamic";

export async function GET(request:Request) {
  const ids=(new URL(request.url).searchParams.get("ids")??"").split(",");
  if(ids.length>coverBatchSize || !ids.every(id=>coverId.test(id)))return new Response(null,{status:400});
  const index = await kitCovers();
  const rows = coverSubset(index, ids);
  // 批量下发已核验的 CDN 缩略图，保留站内地址供签名失效时重新取图。
  for (const row of Object.values(rows)) {
    if (!row.image.startsWith(coverPath)) continue;
    const key = coverKey(index, listCover(row.image).slice(coverPath.length));
    const link = key && resolveModGlbUrl(key);
    if (link && link.via === "cdn_auth") row.thumbnail = link.url;
  }
  return Response.json(rows,{headers:{
    "Cache-Control":process.env.NEXT_PUBLIC_LEMO_BACKEND==="mock" || Object.keys(rows).length!==ids.length
      ? "no-store" : "private, max-age=60"
  }});
}
