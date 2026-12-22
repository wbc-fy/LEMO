import "server-only";
import { join } from "node:path";
import { readFile, stat } from "node:fs/promises";
import { z } from "zod";
import { type Kit, hash } from "./public-index";
import type { KitPreview } from "../kitPreviews";
import { sameEdition } from "./kit-specs";
import { coverPath } from "../publicKitCovers";
import { terms, version } from "./flash-schema.mjs";
type Data = Record<string, unknown>;
const memo = new Map<string, { key: string; rows: Data }>();
export async function extraIndex(
  file: "public-covers/flash-v2.json" | "public-covers/kit-search-tags.json" | "brand-pages.json",
): Promise<Data> {
  const path = join(
    (file === "brand-pages.json" && process.env.LEMO_KIT_FACTS_DIR) ||
      process.env.LEMO_SYNC_DIR ||
      ".model-sync",
    file,
  );
  try {
    const s = await stat(path);
    if (s.size > 32000000) return {};
    const key = [path, s.ino, s.mtimeMs, s.size].join(":");
    const prev = memo.get(file);
    if (prev?.key === key) return prev.rows;
    const data = JSON.parse(await readFile(path, "utf8"));
    const rows =
      file === "brand-pages.json"
        ? data
        : data.version === (file === "public-covers/kit-search-tags.json" ? "search-v1" : version)
          ? data.rows
          : null;
    if (!rows || typeof rows !== "object" || Array.isArray(rows)) return {};
    memo.set(file, { key, rows });
    return rows;
  } catch {
    return {};
  }
}
const known = new Set(terms);
export function flashEntry(k: Kit, cover: KitPreview, rows: Data) {
  const identity = cover.identity;
  if (!identity || !sameEdition(k, identity)) return;
  const files = [...new Set([cover.image, ...(cover.gallery || [])])].map((p) =>
    p.slice(coverPath.length),
  );
  const views: Data = {};
  let checked = 0;
  for (const f of files) {
    if (!f.startsWith(k.id + "-")) continue;
    const entry = rows[f] as { tags?: unknown };
    if (
      !Array.isArray(entry?.tags) ||
      entry.tags.length > 12 ||
      !entry.tags.every((t) => known.has(t))
    )
      continue;
    checked++;
    const tags = new Set<string>(entry.tags);
    for (const pair of [
      ["轻装甲", "重装甲"],
      ["短发", "长发"],
      ["娇小", "高挑"],
    ]) {
      if (pair.every((t) => tags.has(t))) for (const t of pair) tags.delete(t);
    }
    if (tags.has("头盔"))
      for (const tag of tags)
        if (tag.endsWith("发") || tag === "齐刘海") tags.delete(tag);
    if (tags.size) views[f] = { zh: "", tags: [...tags] };
  }
  if (!checked) return;
  return {
    checked,
    key: hash(
      JSON.stringify([
        k.id,
        identity.name,
        identity.brand,
        identity.productNo,
        ...files,
      ]),
    ),
    views,
  };
}
const page = z.object({
  time: z.number().int(),
  key: z.string(),
  updated: z.string(),
  facts: z.object({
    site: z.enum(["藏玩阁", "Good Smile US", "INART"]),
    sku: z
      .string()
      .regex(/^[A-Z0-9-]{4,24}$/)
      .optional(),
    material: z
      .string()
      .max(72)
      .regex(/^(?:ABS|PVC|POM|PS|合金)(?:、(?:ABS|PVC|POM|PS|合金))*$/)
      .optional(),
    rating: z
      .object({
        value: z.number().min(1).max(5),
        count: z.number().int().positive().max(1000000),
      })
      .optional(),
  }),
});
export function withBrandPage(
  k: Kit,
  cover: KitPreview | undefined,
  index: Data,
): Kit {
  if (
    !index[k.id] ||
    k.pendingVerification ||
    !cover?.identity ||
    !sameEdition(k, cover.identity)
  )
    return k;
  const row = page.safeParse(index[k.id]).data;
  const { name, brand, productNo } = cover.identity;
  if (
    !row ||
    k.updated !== row.updated ||
    row.time > Date.now() ||
    Date.now() - row.time >= 604800000 ||
    row.key !== hash(JSON.stringify([name, brand, productNo, cover.page]))
  )
    return k;
  const { site, sku, material, rating } = row.facts;
  const domain = {
    藏玩阁: "www.cangtoys.com",
    INART: "global.inart.studio",
    "Good Smile US": "www.goodsmileus.com",
  }[site];
  if (
    !cover.page.startsWith("https://" + domain + "/products/") ||
    (site !== "Good Smile US" && site !== brand) ||
    (sku && [productNo, cover.info?.sku].some((v) => v && v !== sku))
  )
    return k;
  const fields = [
    sku && "页面货号 " + sku,
    material && !cover.info?.material && "材质 " + material,
    rating &&
      site === "INART" &&
      "商品页汇总评分 " +
        rating.value +
        "/5（" +
        rating.count +
        "条，可能合并版本，不代表同款玩家体验）",
  ].filter(Boolean);
  if (!fields.length) return k;
  const note = "页面核对 " + site + " · " + fields.join(" · ");
  return {
    ...k,
    pageNote: note,
    text: k.text + " · " + note,
    search: k.search + "|" + (sku || "").toLowerCase(),
  };
}
