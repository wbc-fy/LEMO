import { rateLimitResponse } from "@/lib/server/rateLimit";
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
      const [index, bank] = await Promise.all([kitIndex(), plan.groups.length ? pictureBank() : undefined]);
      const vector = bank?.size ? await textVector(plan.groups.map(g => [g.key]), signal) : undefined;
      const hits = await semanticHits(index, plan, vector, bank, signal);
      return Response.json({ hits, mode: "text" }, { headers });
    }
    if (raw[0] !== 255 || raw[1] !== 216 || raw[2] !== 255) return fail(400);
    const sharp = (await import("sharp")).default;
    const jpeg = await sharp(raw, { limitInputPixels: 1000000, failOn: "warning" })
      .rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true }).jpeg().toBuffer().catch(() => null);
    if (!jpeg) return fail(400);
    const [index, bank] = await Promise.all([kitIndex(), pictureBank()]);
    const [encoded, grids, signature] = await Promise.all([
      bank?.size ? imageVector(jpeg, signal) : undefined,
      gridIndex().catch(() => undefined),
      visualSignature(jpeg),
    ]);
    const grid = Buffer.from(signature, "base64");
    if (encoded && bank) {
      const hits = await imageHits(index.looks, { ...encoded, bank, grid, grids }, signal);
      return Response.json({ hits, mode: "image" }, { headers });
    }
    if (!grids?.size) return fail(503);
    return Response.json({ hits: await imageHits(index.looks, { grid, bank: grids }, signal), mode: "grid" }, { headers });
  } catch {
    return fail(503);
  }
}
