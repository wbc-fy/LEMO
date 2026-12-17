import { kitCovers } from "../../kits/previews";
import { coverBatchSize, coverId, coverSubset } from "@/lib/coverBatch";

export const dynamic = "force-dynamic";

export async function GET(request:Request) {
  const ids=(new URL(request.url).searchParams.get("ids")??"").split(",");
  if(ids.length>coverBatchSize || !ids.every(id=>coverId.test(id)))return new Response(null,{status:400});
  const rows=coverSubset(await kitCovers(),ids);
  return Response.json(rows,{headers:{
    "Cache-Control":process.env.NEXT_PUBLIC_LEMO_BACKEND==="mock" || Object.keys(rows).length!==ids.length
      ? "no-store" : "private, max-age=60"
  }});
}
