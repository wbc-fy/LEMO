import { similarSource } from "@/lib/edition/catalog-routing";
import { discoveryIndex, similarCatalog } from "@/lib/siteDiscovery.server";
import { rateLimitResponse } from "@/lib/server/rateLimit";
import { kitIndex } from "@/lib/kitIndex.server";
import { pictureBank } from "@/lib/knowledge/clip";
import { gridIndex, lookStamp } from "@/lib/searchDiscovery.server";
import { recommendations } from "@/lib/kitLooks.server";
import { hash } from "@/lib/knowledge/public-index";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^(kit:)?[a-z0-9]{15}$/.test(id)) return new Response(null, { status: 400 });
  const sourceKind = similarSource(id, request);
  if (sourceKind !== "public") {
    const headers = {"Cache-Control":"no-store"};
    if (sourceKind === "denied") return new Response(null,{status:404,headers});
    const limited = rateLimitResponse(request,"model-discovery",24,60_000);
    if (limited) return limited;
    const catalog = await discoveryIndex(request,true,true,id).catch(()=>null);
    if (!catalog) return new Response(null,{status:503,headers});
    const {index,partial} = catalog;
    if (!index.looks.has(id)) return new Response(null,{status:404,headers});
    const items = similarCatalog(id,catalog);
    return Response.json({id,items,partial}, {headers});
  }
  try {
    const { looks } = await kitIndex();
    const source = looks.get(id);
    if (!source) return new Response(null, { status: 404 });
    const { vectors: stamp, version } = await lookStamp();
    const [vectors, grids] = await Promise.all([
      stamp ? pictureBank(stamp).catch(() => undefined) : undefined,
      gridIndex().catch(() => undefined),
    ]);
    const items = await recommendations(id, looks, vectors, grids);
    return Response.json(
      { id, source: source.key, bank: hash(version).slice(0, 16), items },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return new Response(null, { status: 503 });
  }
}
