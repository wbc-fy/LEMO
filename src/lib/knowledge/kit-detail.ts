import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Kit } from "./public-index";
import { heightMm, kitSpecs } from "./kit-specs";
import type { KitPreviews } from "../kitPreviews";
const detail = z.object({
  key: z.string().regex(/^[a-f0-9]{64}$/),
  time: z.number().int(),
  issue: z
    .enum([
      "制造商不一致",
      "比例待核",
      "货号待核",
      "标题或链接待核",
      "缺制造商",
      "无可用规格",
    ])
    .optional(),
  info: z
    .object({
      scale: z
        .string()
        .regex(/^(1\/[1-9]\d{0,3}|无固定比例)$/)
        .optional(),
      sku: z
        .string()
        .regex(/^[a-z0-9-]{3,24}$/i)
        .optional(),
      size: z
        .string()
        .regex(/^[高长宽]约 \d{1,4}(?:\.\d+)? mm$/)
        .optional(),
      material: z
        .string()
        .max(96)
        .regex(
          /^(ABS|PE|PVC|PS|POM|PC|PP|PA|PMMA|PET|TPR|PU|TPE|Metal|Steel|Iron|Acrylic|Magnet)(、(ABS|PE|PVC|PS|POM|PC|PP|PA|PMMA|PET|TPR|PU|TPE|Metal|Steel|Iron|Acrylic|Magnet))*$/i,
        )
        .optional(),
    })
    .strict()
    .optional(),
});
type Records = Record<string, unknown>;
let cache: { key: string; rows: Records } | undefined;
export async function details(): Promise<Records> {
  const file = join(
    process.env.LEMO_KIT_FACTS_DIR ||
      process.env.LEMO_SYNC_DIR ||
      ".model-sync",
    "kit-detail.json",
  );
  try {
    const s = await stat(file);
    if (s.size > 8000000) return {};
    const key = [file, s.ino, s.size, s.mtimeMs].join(":");
    if (cache?.key !== key) {
      const rows = JSON.parse(await readFile(file, "utf8"));
      if (!rows || typeof rows !== "object") return {};
      cache = { key, rows };
    }
    return cache.rows;
  } catch {
    return {};
  }
}

// 不同来源按字段分别署名，只补缺，不覆盖已审核字段。制造商、比例或货号冲突的记录只供点名核对。
export function resolveSpecs(k: Kit, covers: KitPreviews, rows: Records) {
  const base = kitSpecs(k, covers[k.id]);
  if (
    !rows[k.id] ||
    !k.detailKey ||
    k.brand !== "寿屋" ||
    !/^https:\/\/kotobukiya-us\.com\/products\/\d{8,16}$/.test(k.sourceUrl)
  )
    return base;
  const r = detail.safeParse(rows[k.id]).data;
  if (!r || r.key !== k.detailKey || Date.now() < r.time) return base;
  if (r.issue && ["制造商不一致", "比例待核", "货号待核"].includes(r.issue))
    return {
      issue: r.issue,
      blocked: true,
      fields: undefined,
      site: undefined,
      summary: undefined,
      concise: undefined,
    } as const;
  if (
    Date.now() - r.time >= 7 * 86400000 ||
    !r.info ||
    r.issue ||
    base.issue === "参数冲突"
  )
    return base;
  const existing = base.fields;
  const height = heightMm(existing?.size);
  const newHeight = heightMm(r.info.size);
  if (
    (height && newHeight && height !== newHeight) ||
    (existing?.scale && r.info.scale && existing.scale !== r.info.scale) ||
    (existing?.sku && r.info.sku && existing.sku !== r.info.sku)
  )
    return {
      issue: "规格待核",
      blocked: true,
      fields: undefined,
      site: undefined,
      summary: undefined,
      concise: undefined,
    } as const;
  const model = { ...k, identityHash: undefined };
  const source = { identity: k, site: "寿屋美国商品页", info: r.info };
  const checked = kitSpecs(model, source);
  if (!checked.fields) return checked;
  if (!existing) return { ...checked, verified: true };
  const missing = Object.fromEntries(
    Object.entries(r.info).filter(([key]) => !Object.hasOwn(existing, key)),
  );
  const extra = kitSpecs(model, { ...source, info: missing });
  if (!extra.fields) return { ...base, verified: true };
  const merged = kitSpecs(model, {
    ...source,
    info: { ...existing, ...extra.fields },
  });
  return {
    ...merged,
    site: base.site + "、" + extra.site,
    summary: base.summary + " · " + extra.summary,
    verified: true,
  };
}
