import { readReviews, reviewed } from "../kitTags/review.server";
import { commentReviews } from "./comment-reviews";
import { extraIndex, flashEntry, withBrandPage } from "./kit-enrichment";
import { palettes, withPalette } from "./kit-palette";
import "server-only";
import { readFile, stat } from "node:fs/promises";
import { z } from "zod";
import { join } from "node:path";
import { allCovers } from "../makerCovers";
import { communityTerms, playerTerms } from "./player-terms";
import { reviews, bindReviews } from "./web-reviews";
import { details, resolveSpecs } from "./kit-detail";
import { sameEdition } from "./kit-specs";
import { pictureBank, decodeVector } from "./clip";
import { coverPath } from "../publicKitCovers";
import type { KitPreviews } from "../kitPreviews";
import { compact, hash, refreshCatalog, type Kit } from "./public-index";

const file = join(
  process.env.LEMO_SYNC_DIR || ".model-sync",
  "public-covers",
  "visual-zh.json",
);
const record = z.object({
  key: z.string().regex(/^[0-9a-f]{64}$/),
  zh: z
    .string()
    .max(55)
    .regex(/^[\p{Script=Han}a-zA-Z0-9 .\-·/()（）]*$/u),
  tags: z.array(z.string().regex(/^[\p{Script=Han}]{2,8}$/u)).max(10),
});
const view = record.omit({ key: true }).extend({
  tags: z.array(z.string().regex(/^[\p{Script=Han}]{2,8}$/u)).max(48),
  vector: z.string().max(684).optional(),
});
const decoded = new WeakMap<
  object,
  NonNullable<Kit["views"]>[number] & { zh: string }
>();
function parseView(raw: unknown) {
  if (!raw || typeof raw !== "object") return;
  const cached = decoded.get(raw);
  if (cached) return cached;
  const result = view.safeParse(raw);
  if (!result.success) return;
  const { tags, zh, vector } = result.data;
  const item = { tags: [...new Set(tags)], zh, vector: decodeVector(vector) };
  decoded.set(raw, item);
  return item;
}
type Rows = Record<string, unknown>;
let cached: { version: string; rows: Rows } | undefined;
export async function loadVisualRows(): Promise<Rows> {
  try {
    const s = await stat(file);
    if (s.size > 96_000_000) return {};
    const version = [s.ino, s.mtimeMs, s.size].join("/");
    if (cached?.version === version) return cached.rows;
    const rows = JSON.parse(await readFile(file, "utf8"));
    if (!rows || typeof rows !== "object" || Array.isArray(rows)) return {};
    cached = { version, rows };
    return rows;
  } catch {
    return {};
  }
}

export function withSpecs(k: Kit, covers: KitPreviews, rows: Rows = {}): Kit {
  const result = resolveSpecs(k, covers, rows);
  if ("blocked" in result || result.issue === "参数冲突")
    return {
      ...k,
      pendingVerification: true,
      verificationIssue: result.issue,
      text:
        k.text + " · 待复核：" + result.issue + "，仅展示登记信息，不作推荐",
    };
  if (!result.fields) return k;
  const { summary, fields, concise } = result;
  return {
    ...k,
    scale: k.scale || fields.scale || "",
    size: fields.size,
    specs: concise || undefined,
    text: k.text + " · " + summary,
    search: k.search + "|" + compact(Object.values(fields).join("|")),
  };
}

export function enrich(k: Kit, covers: KitPreviews, rows: Rows): Kit {
  const cover = covers[k.id],
    identity = cover?.identity;
  if (!identity || !cover.image.startsWith(coverPath)) return k;
  // 展示名会清除引用符号，版本名可能正好包含方括号。以清洗前的完整身份比对。
  const original = [k.id, identity.name, identity.brand, identity.productNo];
  if (!sameEdition(k, identity)) return k;
  const entry = rows[k.id];
  if (entry && typeof entry === "object" && "views" in entry) {
    const files = [...new Set([cover.image, ...(cover.gallery ?? [])])].map(
      (path) => path.slice(coverPath.length),
    );
    if (
      !("key" in entry) ||
      entry.key !== hash(JSON.stringify([...original, ...files])) ||
      !entry.views ||
      typeof entry.views !== "object"
    )
      return k;
    const data = entry.views as Rows;
    const views = files.flatMap((file) => {
      const view = parseView(data[file]);
      return view ? [{ ...view, image: coverPath + file }] : [];
    });
    if (!views.length) return k;
    const votes = new Map<string, number>();
    for (const { tags } of views)
      for (const tag of tags) votes.set(tag, (votes.get(tag) ?? 0) + 1);
    const tags = [...votes.keys()].sort(
      (a, b) => votes.get(b)! - votes.get(a)!,
    );
    const common = tags.filter((t) => votes.get(t)! > 1).join("、");
    const single = tags.filter((t) => votes.get(t) === 1).join("、");
    const zh = k.zh || views.find((v) => v.zh)?.zh;
    const visual = [
      common && "多图一致：" + common,
      single && "单图线索：" + single,
    ]
      .filter(Boolean)
      .join("。");
    return {
      ...k,
      views,
      zh,
      visual,
      search: [k.search, compact(zh ?? ""), compact(visual)].join("|"),
      text: visual ? k.text + " · 图库识别（仅供参考）" + visual : k.text,
    };
  }
  const parsed = record.safeParse(entry);
  if (!parsed.success) return k;
  const { key, zh: generated, tags } = parsed.data;
  if (
    key !==
    hash(JSON.stringify([...original, cover.image.slice(coverPath.length)]))
  )
    return k;
  const zh = k.zh || generated;
  const visual = tags.join("、");
  const note = visual ? "封面识别（仅供参考）" + visual : "";
  if (!note && !generated) return k;
  return {
    ...k,
    zh,
    views: [{ tags }],
    visual,
    search:
      k.search + "|" + compact(visual) + "|" + compact(k.zh ? "" : generated),
    text: note ? k.text + " · " + note : k.text,
  };
}

// 每轮共享同一个公开快照；图集派生值不写回档案，撤图或改版立即失效。
export async function visualCatalog() {
  const [
    snapshot,
    covers,
    terms,
    rows,
    external,
    comments,
    detailRows,
    colors,
    vectors,
    flash,
    brandPages,
    decisions,
  ] = await Promise.all([
    refreshCatalog(),
    allCovers(),
    communityTerms(),
    loadVisualRows(),
    reviews(),
    commentReviews(),
    details(),
    palettes(),
    pictureBank(),
    extraIndex("public-covers/flash-v2.json"),
    extraIndex("brand-pages.json"),
    readReviews(),
  ]);

  const detailed = new Map(
    [...snapshot.kits].map(([id, k]) => [id, withSpecs(k, covers, detailRows)]),
  );
  const web = bindReviews(detailed, [...comments, ...external]);
  const kits = new Map<string, Kit>();
  for (const [id, k] of detailed) {
    if (k.pendingVerification) {
      kits.set(id, k);
      continue;
    }
    const online = web.get(id);
    const aliases = playerTerms(k.name, [
      ...(terms.aliases.get(id) || []),
      ...(online?.aliases || []),
    ]);
    const cover = covers[id];
    const found = cover && flashEntry(k, cover, flash);
    const { result: enriched, snapshot: tags } = reviewed(
      k,
      enrich(k, covers, found ? { [id]: found } : rows),
      decisions,
    );
    let entry = withPalette(
      withBrandPage(enriched, cover, brandPages),
      cover,
      colors,
      new Set(tags.tags.filter((t) => !t.weight).map((t) => t.label)),
    );
    if (found) entry = { ...entry, flashChecked: found.checked };
    if (vectors && cover && sameEdition(k, cover.identity)) {
      const values = [cover.image, ...(cover.gallery || [])].flatMap(
        (path) => vectors.get(path.slice(coverPath.length)) || [],
      );
      if (values.length) entry = { ...entry, pictureVectors: values };
    }
    const feedback =
      [terms.feedback.get(id), online?.feedback].filter(Boolean).join("；") ||
      undefined;
    kits.set(
      id,
      aliases.length || feedback
        ? {
            ...entry,
            playerTerms: aliases,
            learnedTerms: [
              ...(terms.aliases.get(id) || []),
              ...(online?.aliases || []),
            ],
            feedback,
            search: [
              entry.search,
              aliases.join("|"),
              compact((feedback ?? "").replace(/〔评[a-f0-9]{12}〕/g, "")),
            ].join("|"),
          }
        : entry,
    );
  }
  return { ...snapshot, kits };
}
