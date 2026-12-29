import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { apiConfig } from "./config";
import { configuredRoutes } from "./api/core/site-routing";
import { isLocalPreview, type KitPreviews } from "./kitPreviews";
import { officialPage, officialPair } from "./kitOfficials.mjs";
import { parsePublicCovers } from "./publicKitCovers";

// 私有核对清单永远不经公开清单入口加载。仅在模拟后端按需从原站预览。
export async function localOfficials(host: string, backend?: string): Promise<KitPreviews> {
  const file = process.env.LEMO_LOCAL_OFFICIAL_REVIEW;
  if (!file || !isLocalPreview(host,backend)) return {};
  try {
    const result: KitPreviews = {};
    for (const {id,brand,name,productNo,version,images,page} of JSON.parse(await readFile(file,"utf8"))) {
      if (!/^[a-z0-9]{15}$/.test(id) || !Array.isArray(images) || !images.length ||
        ![brand,name,productNo,version].every(x => typeof x === "string") ||
        !images.every(url => officialPair(brand,page,url))) continue;
      result[id] = {image:images[0],gallery:images.slice(1),site:brand,page,mark:"local",identity:{brand,name,productNo,version}};
    }
    return result;
  } catch { return {}; }
}

// 仅显式固定整批摘要后生效。生产只接受已入库的文件键，不向浏览器下发外站图址或审核材料。
export function parseOfficials(raw: string, digest: string): KitPreviews {
  const covers = parsePublicCovers(raw,digest);
  const rows = JSON.parse(raw);
  for (const [id,cover] of Object.entries(covers)) {
    if (!cover.identity || typeof rows[id].version !== "string") throw Error("缺少官图版本");
    if (!officialPage(cover.identity.brand,cover.page)) throw Error("厂商品牌和出处不匹配");
    cover.identity.version = rows[id].version;
    cover.mark = "official";
  }
  return covers;
}
let approved: {digest:string; rows:KitPreviews} | undefined;
export async function officialCovers(): Promise<KitPreviews | undefined> {
  const digest = process.env.LEMO_KIT_OFFICIAL_SHA256;
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) return;
  if (approved?.digest === digest) return approved.rows;
  try {
    const file = resolve(process.env.LEMO_SYNC_DIR || ".model-sync","public-covers","official.json");
    const rows = parseOfficials(await readFile(file,"utf8"),digest);
    approved = {digest,rows};
    return rows;
  } catch { console.error("厂商图片发布清单校验失败"); }
}

let filtered: {source:KitPreviews; key:string; copy:KitPreviews} | undefined;
// 不能按文件摘要缓存投诉状态。每次查清单和签发跳转前重新读取，接口不可用时仅保留文字档案。
export async function visibleCovers(rows: KitPreviews): Promise<KitPreviews> {
  if (apiConfig.backend === "mock") return rows;
  const base = configuredRoutes()?.pb.tools || process.env.LEMO_PB_SERVER_URL || apiConfig.pbUrl;
  try {
    const res = await fetch(base.replace(/\/+$/, "") + "/api/lemo/kit-image-holds", {
      cache:"no-store", redirect:"error", signal:AbortSignal.timeout(2000),
    });
    if (!res.ok) return {};
    const ids: unknown = await res.json();
    if (!Array.isArray(ids) || !ids.every(id => typeof id === "string")) return {};
    if (!ids.length) return rows;
    // 快照按对象身份复用。只在限制集合或底层发布版本变化时重建，不复用旧查询结果。
    const key = JSON.stringify(ids.sort());
    if (filtered?.source === rows && filtered.key === key) return filtered.copy;
    const copy = { ...rows };
    for (const id of ids) delete copy[id];
    filtered = { source:rows, key, copy };
    return copy;
  } catch { return {}; }
}
