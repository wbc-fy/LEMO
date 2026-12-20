import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { KitPreview } from "../kitPreviews";
import { sameEdition } from "./kit-specs";
import type { Kit } from "./public-index";
type Index = Record<string, unknown>;
let cached: { key: string; data: Index } | undefined;
export async function palettes(): Promise<Index> {
  const path = join(
    process.env.LEMO_SYNC_DIR || ".model-sync",
    "public-covers",
    "palette-v1.json",
  );
  try {
    const s = await stat(path);
    if (s.size > 16000000) return {};
    const key = [path, s.ino, s.size, s.mtimeMs].join(":");
    if (cached?.key === key) return cached.data;
    const data = JSON.parse(await readFile(path, "utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    cached = { key, data };
    return data;
  } catch {
    return {};
  }
}

export function withPalette(
  k: Kit,
  cover: KitPreview | undefined,
  index: Index,
  excluded: ReadonlySet<string> = new Set(),
): Kit {
  if (!cover || !sameEdition(k, cover.identity) || k.pendingVerification)
    return k;
  const paths = [cover.image, ...(cover.gallery || [])];
  const votes = new Map<string, number>();
  const checked = new Set<string>();
  for (const path of paths) {
    const file = path.split("/").pop()!;
    if (!file.startsWith(k.id + "-") || checked.has(file)) continue;
    const colors = index[file];
    if (
      !Array.isArray(colors) ||
      colors.length > 3 ||
      !colors.every(
        (c) => typeof c === "string" && /^[红橙黄绿青蓝紫粉黑白]色$/.test(c),
      )
    )
      continue;
    checked.add(file);
    for (const c of new Set(colors)) if(!excluded.has(c))votes.set(c, 1 + (votes.get(c) || 0));
  }
  if (!checked.size) return k;
  const hits = [...votes]
    .filter(([, n]) => n >= Math.max(2, Math.ceil(checked.size / 2)))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  const note = hits.length
    ? "图片配色线索（含背景，非实物确认）" +
      hits.map(([c, n]) => c + " " + n + "/" + checked.size + "图").join("、")
    : "";
  return {
    ...k,
    paletteCount: checked.size,
    palette: note || undefined,
    text: note ? k.text + " · " + note : k.text,
    search: note ? k.search + "|" + hits.map(([c]) => c).join("|") : k.search,
  };
}
