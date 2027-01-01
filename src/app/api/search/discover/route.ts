import { rateLimitResponse } from "@/lib/server/rateLimit";
import { discoveryCatalog } from "@/lib/siteDiscovery.server";
import { kitIndex } from "@/lib/kitIndex.server";
import { imageVector, pictureBank, textVector } from "@/lib/knowledge/clip";
import { gridIndex, imageHits, semanticHits, semanticPlan } from "@/lib/searchDiscovery.server";
import { visualSignature } from "@/lib/visualSignature.mjs";

const headers = { "Cache-Control": "no-store" };
const fail = (status: number) => new Response(null, { status, headers });

// 同时限制声明长度和实际流量，禁止把客户端指定的地址交给服务端下载。
async function readBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get("content-length")) > limit) return;
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); return; }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

// 公开档案仍由原索引匿名加载。本站索引只在本次请求内合入，绝不修改公共索引及向量库。
async function discoveryIndex(request:Request, image:boolean, encode:boolean) {
  let partial = false;
  const unavailable = () => { partial=true; return undefined; };
  const [original,site,bank,grids] = await Promise.all([
    Promise.resolve(kitIndex()).catch(unavailable),
    discoveryCatalog(request,image).catch(unavailable),
    encode ? pictureBank().catch(()=>undefined) : undefined,
    image ? gridIndex().catch(()=>undefined) : undefined,
  ]);
  if (!original && !site) throw Error("目录无法读取");
  const index = site ? {
    entries:[...(original?.entries ?? []),...site.entries],
    looks:new Map([...(original?.looks ?? []),...site.looks]),
  } : original!;
  return {
    index,
    bank:site?.bank.size ? new Map([...(bank ?? []),...site.bank]) : bank,
    grids:site?.grids.size ? new Map([...(grids ?? []),...site.grids]) : grids,
    partial:partial || site?.partial || undefined,
  };
}

export async function POST(request: Request) {
  const mime = request.headers.get("content-type")?.split(";")[0];
  const image = mime === "image/jpeg";
  if (!image && mime !== "application/json") return fail(415);
  const limited = rateLimitResponse(request, "model-discovery", 24, 60_000);
  if (limited) return limited;
  const raw = await readBody(request, image ? 524288 : 2048).catch(() => undefined);
  if (!raw) return fail(413);
  const signal = request.signal;
  try {
    if (!image) {
      const body = await new Response(raw.toString("utf8")).json().catch(() => null);
      if (typeof body?.text !== "string" || !body.text.trim() || body.text.length > 160) return fail(400);
      const plan = semanticPlan(body.text);
      const {index,bank,partial} = await discoveryIndex(request,false,!!plan.groups.length);
      const vector = bank?.size ? await textVector(plan.groups.map(g => [g.key]), signal) : undefined;
      const hits = await semanticHits(index, plan, vector, bank, signal);
      return Response.json({ hits, mode: "text", partial }, { headers });
    }
    if (raw[0] !== 255 || raw[1] !== 216 || raw[2] !== 255) return fail(400);
    const sharp = (await import("sharp")).default;
    const jpeg = await sharp(raw, { limitInputPixels: 1000000, failOn: "warning" })
      .rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true }).jpeg().toBuffer().catch(() => null);
    if (!jpeg) return fail(400);
    const {index,bank,grids,partial} = await discoveryIndex(request,true,true);
    const [encoded, signature] = await Promise.all([
      bank?.size ? imageVector(jpeg, signal) : undefined,
      visualSignature(jpeg),
    ]);
    const grid = Buffer.from(signature, "base64");
    if (encoded && bank) {
      const hits = await imageHits(index.looks, { ...encoded, bank, grid, grids }, signal);
      // 过渡期允许只有颜色网格的首图参与同一查询，不把颜色分数伪作向量相似度。
      if (grids?.size && hits.length < 12) {
        const rest = new Map([...index.looks].filter(([,row])=>!row.files.some(file=>bank.has(file))));
        const other = await imageHits(rest,{grid,bank:grids},signal);
        hits.push(...other.slice(0,12-hits.length));
      }
      return Response.json({ hits, mode: "image", partial }, { headers });
    }
    if (!grids?.size) return fail(503);
    return Response.json({ hits: await imageHits(index.looks, { grid, bank: grids }, signal), mode: "grid", partial }, { headers });
  } catch {
    return fail(503);
  }
}
