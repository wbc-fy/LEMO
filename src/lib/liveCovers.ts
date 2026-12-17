import accounts from "./weiboAccounts.json";
import { domesticSource } from "./domesticSources.mjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { catalogSource, sources } from "./catalogRegistry.mjs";
import type { KitPreviews } from "./kitPreviews";
import { parsePublicCovers } from "./publicKitCovers";

// 只有发布器能原子切换指针。按版本缓存，切换失败时保留上次通过校验的图库。
export function liveReader(dir:string) {
  let version = "";
  let current: KitPreviews = {};
  let pending: Promise<KitPreviews> | undefined;
  async function refresh() {
    try {
      const next = (await readFile(join(dir,"live.sha256"),"utf8")).trim();
      if (next === version) return current;
      if (!/^[a-f0-9]{64}$/.test(next)) throw Error();
      const raw = await readFile(join(dir,"live-" + next + ".json"),"utf8");
      const rows = parsePublicCovers(raw,next);
      for (const [id,row] of Object.entries(rows)) {
        const key = catalogSource(row.page);
        const official = domesticSource(row.page);
        const valid = official ? official.site === row.site && official.brand === row.identity?.brand :
          /^https:\/\/www\.sina\.cn\/news\/detail\/\d{16}\.html$/.test(row.page) ?
            Object.values(accounts).some(([brand,author])=>brand===row.identity?.brand && row.site==="微博 · "+author) :
          key && sources[key as keyof typeof sources][2] === row.site;
        if (!/^auto[a-f0-9]{11}$/.test(id) || !valid || !row.gallery?.length) throw Error();
      }
      current = rows;
      version = next;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("增量图库校验失败");
    }
    return current;
  }
  return () => pending ??= refresh().finally(() => { pending = undefined; });
}
