import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { catalogNote } from "./catalogNote.server";

const note = z.object({
  brand: z.string().max(240),
  name: z.string().min(1).max(600),
  sourceUrl: z.string().max(2000),
  keywords: z.array(z.string().min(2).max(24).regex(/[一-龥]/)).max(16).optional(),
  title: z.string().min(2).max(180).regex(/[一-龥]/),
  text: z.string().min(25).max(260).regex(/[一-龥]/),
  url: z.string().max(1500).url().startsWith("https://"),
});

type Notes = Record<string, z.infer<typeof note>>;
const empty: Notes = {};
let cache: { key: string; data: Notes } | undefined;

// 数据目录由发布器原子切换。故障时继续使用随版本发布的资料。
export async function liveNotes(): Promise<Notes> {
  const path = join(process.env.LEMO_SYNC_DIR || ".model-sync", "public-covers/kit-notes.json");
  try {
    const s = await stat(path);
    if (s.size > 16_000_000) return empty;
    const key = [path, s.ino, s.size, s.mtimeMs].join(":");
    if (cache?.key === key) return cache.data;
    const data: Notes = {};
    const raw = JSON.parse(await readFile(path, "utf8"));
    for (const [id, row] of Object.entries(raw)) {
      if (!/^[a-z0-9]{15}$/.test(id)) continue;
      const parsed = note.safeParse(row);
      if (!parsed.success) continue;
      // 防止旧增量包抢在已核对的官方介绍前面，或重新发布停用来源。
      if ([parsed.data.sourceUrl, parsed.data.url].some(value =>
        /(^|\.)hpoi\.(net|cn)(\.cn)?\.?$/i.test(URL.parse(value)?.hostname ?? ""))) continue;
      const fixed = catalogNote(id);
      if (fixed?.name === parsed.data.name && fixed.brand === parsed.data.brand) {
        if (fixed.sourceUrl && fixed.sourceUrl !== parsed.data.sourceUrl) continue;
        // 旧资料可能只有正文。增量译名不能替换已审校的介绍和出处。
        data[id] = { ...parsed.data, text: fixed.text, url: fixed.url };
        continue;
      }
      data[id] = parsed.data;
    }
    cache = { key, data };
    return data;
  } catch {
    return empty;
  }
}
