import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { KitInfo, KitPreviews } from "./kitPreviews";
import { listCover } from "./listCover";

export const coverDigest = "146ffca91ae963a1ed6f53d32ff319ba9b5e7f45c87be0775836c1004976b79a";
const previousDigest = "3914ef9fd9e002e17a7c47ea67f50bd9ae2402346463b731a9787c69f5f1e1f1";
export const coverPath = "/api/kit-covers/";

function publicPage(value: string) {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password && !url.port &&
    !url.hash && !url.hostname.includes("hpoi") &&
    [...url.searchParams.keys()].every(key => ["v","width","prd_id","grp_id","index","thumb"].includes(key));
}

export function parsePublicCovers(raw: string, digest: string): KitPreviews {
  if (createHash("sha256").update(raw).digest("hex") !== digest) throw Error("封面清单版本不匹配");
  const rows = JSON.parse(raw);
  const covers: KitPreviews = {};
  for (const id of Object.keys(rows)) {
    const { brand, name, productNo, site, file, page } = rows[id];
    if (!/^[a-z0-9]{15}$/.test(id) || ![brand,name,site,file,page].every(v => typeof v === "string" && v.trim()) ||
        typeof productNo !== "string" || !publicPage(page) || !file.startsWith(id + "-") ||
        !/^[a-z0-9]{15}-[a-f0-9]{20}\.(jpg|png|webp)$/.test(file)) throw Error("封面清单字段无效");
    const { gallery = [], info = {} } = rows[id];
    if (!Array.isArray(gallery) || gallery.length > 8 || gallery.some(item =>
      typeof item !== "string" || !item.startsWith(id + "-") || !/^[a-z0-9]{15}-[a-f0-9]{20}\.(jpg|png|webp)$/.test(item)
    ) || new Set([file,...gallery]).size !== gallery.length + 1) throw Error("产品图库文件无效");
    const specs: KitInfo = {};
    for (const key of ["scale","size","material","series","sku","contents","sculptor","price","date","age","finish"] as const) {
      const value = info[key];
      if (typeof value === "string" && value.trim() && value.length <= 300) specs[key] = value.trim();
    }
    covers[id] = { site, image:coverPath + file, page, identity: { brand, name, productNo },
      ...(gallery.length ? { gallery:gallery.map(item => coverPath + item) } : {}),
      ...(Object.keys(specs).length ? { info:specs } : {}) };
  }
  return covers;
}

// 只在新清单尚未挂载时读取旧版。校验失败不能降级或尝试其他文件。
async function loadCovers() {
  const root = ".model-sync/public-covers/";
  try {
    const raw = await readFile(root + "catalog-" + coverDigest + ".json", "utf8");
    return parsePublicCovers(raw, coverDigest);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return parsePublicCovers(await readFile(root + "catalog-gallery.json", "utf8"), previousDigest);
  }
}

// 按发布摘要固定版本。每个 Web 进程只解析一次，读取失败允许后续重试。
let current: Promise<KitPreviews> | undefined;
export function publicCovers() {
  return current ??= loadCovers()
    .catch(error => {
      current = undefined;
      if (error.code !== "ENOENT") console.error("模型封面清单校验失败");
      return {};
    });
}

export function coverKey(covers: KitPreviews, file: string) {
  const row = covers[file.slice(0,15)];
  if (!row || ![row.image,...(row.gallery ?? [])].some(image =>
    coverPath + file === image || coverPath + file === listCover(image))) return null;
  return "mod-parts/kit-covers/" + file;
}
