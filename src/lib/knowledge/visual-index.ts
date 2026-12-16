import "server-only";
import { readFile, stat } from "node:fs/promises";
import { z } from "zod";
import { publicCovers, coverPath } from "../publicKitCovers";
import type { KitPreviews } from "../kitPreviews";
import { compact, hash, refreshCatalog, type Kit } from "./public-index";

const file = ".model-sync/public-covers/visual-zh.json";
const record = z.object({
  key: z.string().regex(/^[0-9a-f]{64}$/),
  zh: z
    .string()
    .max(55)
    .regex(/^[\p{Script=Han}a-zA-Z0-9 .\-·/()（）]*$/u),
  tags: z.array(z.string().regex(/^[\p{Script=Han}]{2,8}$/u)).max(10),
});
type Rows = Record<string, unknown>;
let cached: { version: string; rows: Rows } | undefined;
async function load(): Promise<Rows> {
  try {
    const s = await stat(file);
    if (s.size > 8_000_000) return {};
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

export function enrich(k: Kit, covers: KitPreviews, rows: Rows): Kit {
  const cover = covers[k.id],
    identity = cover?.identity;
  if (!identity || !cover.image.startsWith(coverPath)) return k;
  // 展示名会清除引用符号，版本名可能正好包含方括号。以清洗前的完整身份比对。
  const original = [k.id, identity.name, identity.brand, identity.productNo];
  if (
    hash(JSON.stringify(original)) !==
    (k.identityHash ??
      hash(JSON.stringify([k.id, k.name, k.brand, k.productNo])))
  )
    return k;
  const parsed = record.safeParse(rows[k.id]);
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
    visual,
    search:
      k.search + "|" + compact(visual) + "|" + compact(k.zh ? "" : generated),
    text: note ? k.text + " · " + note : k.text,
  };
}

// 每轮共享同一个公开快照；图集派生值不写回档案，撤图或改版立即失效。
export async function visualCatalog() {
  const [snapshot, covers, rows] = await Promise.all([
    refreshCatalog(),
    publicCovers(),
    load(),
  ]);
  if (!Object.keys(rows).length) return snapshot;
  const kits = new Map<string, Kit>();
  for (const [id, k] of snapshot.kits) kits.set(id, enrich(k, covers, rows));
  return { ...snapshot, kits };
}
