import { sharedAccount } from "@/lib/api/core/site-routing";
import { packCatalog } from "@/lib/kitCatalog";
import { recordKitDemand } from "@/lib/kitDemand.server";
import { pictureStamp } from "@/lib/knowledge/clip";
import { z } from "zod";
import { liveNotes } from "@/lib/liveNotes.server";
import { visualTieBreak } from "@/lib/discoveryTags";
import { kitIndex } from "@/lib/kitIndex.server";
import { currentTrends } from "@/lib/kitTrends.server";
import { kitLines, lineCounts } from "@/lib/kitLines";
import { primaryLine } from "@/lib/kitRecommendations";
import { KIT_PAGE_SIZE, needsKitIndex, kitMatcher, orderKits } from "@/lib/kitMatching";
import { matchesTitle, withKitTitle } from "@/lib/kitTitles";
import { kitHints, selectKits } from "@/lib/kitDiscovery";
import { hash, publicBase } from "@/lib/knowledge/public-index";
import { derivePhotoUrl } from "@/lib/api/core/media";
import { allCovers } from "@/lib/makerCovers";
import { coverForKit } from "@/lib/coverBatch";
import { kitSchema } from "@/lib/schemas";

const field = z.string().max(120);
const schema = z.object({
  keyword: z.string().trim().max(160), page: z.number().int().min(1).max(10000),
  catalog: z.boolean().optional(), brand: field, grade: field, scale: field, line: field.optional(), productType: field.optional(),
  view: z.enum(["summary", "library"]).optional(), trend: z.boolean().optional(), literal: z.boolean().optional(),
  machineCode: field.optional(), newest: z.boolean().optional(),
});

// 在服务端用匿名权限重新读取当页，只返回搜索卡片需要的公开字段。
async function summaries(ids: string[], live: Awaited<ReturnType<typeof kitIndex>>["live"]) {
  if (!ids.length) return [];
  const params = new URLSearchParams({
    filter: ids.map(id => 'id="' + id + '"').join(" || "), skipTotal: "1", perPage: String(ids.length),
    fields: "id,name,brand,sourceUrl,grade,scale,machineCode,productNo,version,aliases,englishName,jan,extraBarcodes,productType,releaseDate,photo,photoCredit,collectionId,collectionName",
  });
  const [response, covers] = await Promise.all([fetch(publicBase() + "/api/collections/kits/records?" + params, {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(2500),
  }), allCovers()]);
  if (!response.ok) throw Error();
  const items = kitSchema.extend({
    photo: z.unknown().optional(), collectionId: z.string().optional(), collectionName: z.string().optional(),
  }).array().parse((await response.json()).items);
  const rows = new Map(items.map(item => [item.id, item]));
  return ids.flatMap(id => {
    const row = rows.get(id);
    if (!row) return [];
    const { name, brand, grade, scale, machineCode, productNo, version, localizedName,
      aliases, englishName, jan, extraBarcodes, productType, releaseDate } = withKitTitle(row, live);
    const uploaded = derivePhotoUrl(row, "640x0");
    const cover = uploaded ? undefined : coverForKit(row, covers[id]);
    return [{ id, name, brand, grade, scale, machineCode, productNo, version, localizedName,
      aliases, englishName, jan, extraBarcodes, productType, releaseDate,
      imageUrl: uploaded || cover?.image, photoCredit: uploaded ? row.photoCredit : cover?.site }];
  });
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  // 仅本站授权目录可参与匹配。摘要、旧协议及匿名预加载仍只读公开索引。
  const scoped = sharedAccount && parsed.data.view === "library" && !parsed.data.trend && request.headers.has("authorization");
  return search(parsed.data, false, scoped ? request : undefined);
}

// 固定的匿名目录才允许 GET。搜索词、走势和筛选仍走原来的 POST。
export function GET(request: Request) {
  if (new URL(request.url).search !== "?catalog=1") return new Response(null, { status: 400 });
  return search({ view: "library", page: 1, keyword: "", brand: "", grade: "", scale: "" }, true);
}

const packed = new WeakMap<Awaited<ReturnType<typeof kitIndex>>, { bank: string; body: string }>();

async function search({ view, trend, page, ...query }: z.infer<typeof schema>, catalog = false, request?: Request) {
  if (!query.keyword && !view) return new Response(null, { status: 400 });
  try {
    if (!view && !needsKitIndex(query.keyword) && !matchesTitle(query.keyword, await liveNotes())) {
      return new Response(null, { status: 400 });
    }
    const [index, site] = await Promise.all([
      kitIndex(),
      request ? import("@/lib/siteDiscovery.server").then(m => m.discoveryCatalog(request,"keywords")).catch(() => undefined) : undefined,
    ]);
    const { results, live } = index;
    const entries = site ? [...index.entries, ...site.entries] : index.entries;
    const trends = trend ? new Set(await currentTrends()) : null;
    const key = hash(JSON.stringify([query, !!view]));
    let matches = trends || request ? undefined : results.get(key);
    const brandRows = query.brand || trends ? entries.filter(({kit}) =>
      (query.catalog === false || !query.brand || kit.brand === query.brand) && (!trends || trends.has(kit.id))) : entries;
    if (!matches) {
      const eligible = kitMatcher({ ...query, keyword: "" });
      const pool = brandRows.filter(({kit}) => eligible(kit) && (!query.line || kitLines(kit).includes(query.line)));
      matches = selectKits(pool, query.keyword, !!view && !query.literal, visualTieBreak(index, query.keyword), sharedAccount && !request);
      orderKits(matches.rows, query);
      if (!trends && !request) {
        if (results.size >= 32) results.delete(results.keys().next().value!);
        results.set(key, matches);
      }
    }
    const { rows, kind } = matches;
    if (!sharedAccount && view && page === 1 && !trend && !query.literal && !query.brand && !query.grade &&
        !query.line && !query.scale && !query.productType && !query.machineCode && query.keyword) {
      recordKitDemand(query.keyword, !rows.length || kind === "similar");
    }
    const hints = view && page === 1 && query.keyword && !/^\d{13}$/.test(query.keyword)
      ? kitHints(matches, query.keyword) : undefined;
    if (view === "library") {
      // 仅提供排序所需的轻量字段。用户偏好不上传，详情仍按页回读。
      const useLooks = !query.keyword && !trend;
      const mix = useLooks && !query.brand && !query.line && !query.grade && !query.scale && !query.productType;
      const bank = useLooks ? hash(await pictureStamp()).slice(0, 16) : undefined;
      const headers = { "Content-Type": "application/json", "Cache-Control": "private, max-age=0" };
      const cached = catalog ? packed.get(index) : undefined;
      if (cached && cached.bank === bank) return new Response(cached.body, { headers });
      const facets = rows.map(kit => {
        const { id, brand, grade, scale, productType, releaseDate } = kit;
        return { id, brand, grade, scale, productType, releaseDate,
          line: mix ? primaryLine(kit) : undefined, machineCode: mix ? kit.machineCode : undefined,
          lookKey: useLooks ? index.looks.get(id)?.key : undefined };
      });
      if (catalog && bank) {
        const body = JSON.stringify(packCatalog(facets, rows, bank));
        packed.set(index, { bank, body });
        return new Response(body, { headers });
      }
      return Response.json({ facets, bank, kind, hints, scores:matches.scores, lines: query.brand ? lineCounts(brandRows.map(row => row.kit)) : [],
        scoped: request ? true : undefined, partial: request && !site ? true : undefined },
        request ? {headers:{"Cache-Control":"private, no-store"}} : undefined);
    }
    const start = (page - 1) * KIT_PAGE_SIZE;
    const ids = rows.slice(start, start + KIT_PAGE_SIZE).map(k => k.id);
    if (view === "summary") return Response.json({ items: await summaries(ids, live), total: rows.length, kind, hints });
    return Response.json({ ids, total: rows.length });
  } catch {
    return new Response(null, { status: 503 });
  }
}
