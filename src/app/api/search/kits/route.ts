import { liveNotes } from "@/lib/liveNotes.server";
import { matchesTitle, withKitTitle } from "@/lib/kitTitles";
import { z } from "zod";
import { allCovers } from "@/lib/makerCovers";
import { kitLines } from "@/lib/kitLines";
import { fields, KIT_PAGE_SIZE, needsKitIndex, kitSearchText, kitMatcher, orderKits } from "@/lib/kitMatching";
import { kitSchema } from "@/lib/schemas";
import { hash, indexKit, pages, publicBase } from "@/lib/knowledge/public-index";
import { details } from "@/lib/knowledge/kit-detail";
import { extraIndex, flashEntry } from "@/lib/knowledge/kit-enrichment";
import { enrich, loadVisualRows, withSpecs } from "@/lib/knowledge/visual-index";

const field = z.string().max(120);
const schema = z.object({
  keyword: z.string().trim().min(1).max(160), page: z.number().int().min(1).max(10000),
  brand: field, grade: field, scale: field, line: field.optional(), productType: field.optional(),
  machineCode: field.optional(), newest: z.boolean().optional(),
});

// 仅用匿名公开档案。按型号和图片版本核对标签，不加载向量库、评论或聊天记录。
type Live = Awaited<ReturnType<typeof liveNotes>>;
async function buildIndex(live: Live) {
  const [rows, covers, legacy, flash, specs] = await Promise.all([
    pages(publicBase(), "kits", ["id", "updated", "sourceUrl", "releaseDate", ...fields].join(","),
      "", AbortSignal.timeout(10000)),
    allCovers(), loadVisualRows(), extraIndex("public-covers/flash-v2.json"), details(),
  ]);
  const entries = rows.flatMap(row => {
    const parsed = kitSchema.safeParse(row);
    if (!parsed.success) return [];
    const kit = withKitTitle(parsed.data, live);
    const cover = covers[kit.id];
    const tags: string[] = [];
    if (kit.name.trim() && kit.brand?.trim() && kit.sourceUrl && cover) {
      const record = withSpecs(indexKit(row), covers, specs);
      if (!record.pendingVerification) {
        const current = flashEntry(record, cover, flash);
        const result = enrich(record, covers, current ? { [kit.id]: current } : legacy);
        if (result.visual) tags.push(result.visual);
        if (result.zh) tags.push(result.zh);
      }
    }
    return [{ kit, text: kitSearchText(kit, tags) }];
  }).sort((a,b) => a.kit.name.localeCompare(b.kit.name) || a.kit.id.localeCompare(b.kit.id));
  return { entries, results: new Map<string, string[]>() };
}

// 并发搜索共用一次构建，失败不缓存。每次翻页再由 PB 确认档案可读。
let cache: { live: Live; until: number; data: ReturnType<typeof buildIndex> } | undefined;
function catalog(live: Live) {
  if (!cache || cache.live !== live || Date.now() >= cache.until) {
    const data = buildIndex(live);
    cache = { live, until: Date.now() + 60_000, data };
    data.catch(() => { if (cache?.data === data) cache = undefined; });
  }
  return cache.data;
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const query = parsed.data;
  const live = await liveNotes();
  if (!needsKitIndex(query.keyword) && !matchesTitle(query.keyword, live)) {
    return new Response(null, { status: 400 });
  }
  try {
    const { entries, results } = await catalog(live);
    // 只在本轮公开索引内复用排序后的 ID，翻页共用，不保存原始搜索词。
    const key = hash(JSON.stringify({ ...query, page: undefined }));
    let ids = results.get(key);
    if (!ids) {
      const matches = kitMatcher(query);
      const rows = entries.filter(({ kit, text }) =>
        (!query.brand || kit.brand === query.brand) && matches(kit, text) &&
        (!query.line || kitLines(kit).includes(query.line))
      ).map(row => row.kit);
      orderKits(rows, query);
      ids = rows.map(kit => kit.id);
      if (results.size >= 32) results.delete(results.keys().next().value!);
      results.set(key, ids);
    }
    const start = (query.page - 1) * KIT_PAGE_SIZE;
    return Response.json({ ids: ids.slice(start, start + KIT_PAGE_SIZE), total: ids.length });
  } catch {
    return new Response(null, { status: 503 });
  }
}
