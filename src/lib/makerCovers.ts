import { officialCovers, visibleCovers } from "./kitRights.server";
import { liveReader } from "./liveCovers";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { KitPreviews } from "./kitPreviews";
import { makerDigest } from "./makerRelease";
import { parsePublicCovers, publicCovers } from "./publicKitCovers";

// 增量清单独立核验。读取失败不影响原有资料库，也不从站外加载。
let task: Promise<KitPreviews> | undefined;
export function makerCovers() {
  const path = resolve(process.env.LEMO_SYNC_DIR || ".model-sync", "public-covers", "makers-" + makerDigest + ".json");
  return task ??= readFile(path, "utf8")
    .then(raw => parsePublicCovers(raw, makerDigest))
    .catch(error => {
      task = undefined;
      if (error.code !== "ENOENT") console.error("成品厂商清单校验失败");
      return {};
    });
}

const live = liveReader(resolve(process.env.LEMO_SYNC_DIR || ".model-sync","public-covers"));

// 读取器仅在清单切换时返回新对象。签名请求复用当前索引，仍逐次检查增量指针。
let snapshot: { base:KitPreviews; extra:KitPreviews; officials?:KitPreviews; incremental:KitPreviews; rows:KitPreviews; empty:boolean } | undefined;
export async function allCovers(): Promise<KitPreviews> {
  const [base, extra, incremental, officials] = await Promise.all([publicCovers(), makerCovers(), live(), officialCovers()]);
  if (snapshot?.base !== base || snapshot.extra !== extra || snapshot.incremental !== incremental || snapshot.officials !== officials) {
    const rows={ ...incremental, ...extra, ...base, ...officials };
    snapshot={base,extra,incremental,officials,rows,empty:!Object.keys(rows).length};
  }
  return snapshot.empty ? snapshot.rows : visibleCovers(snapshot.rows);
}
