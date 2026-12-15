import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { KitPreviews } from "./kitPreviews";
import { listCover } from "./listCover";

export const coverDigest = "5ac9e98abbf710b183487c6c83500ed2bd477c647892009f78ff47030e3aec3d";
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
    covers[id] = { site, image:coverPath + file, page, identity: { brand, name, productNo } };
  }
  return covers;
}

// 按发布摘要固定版本。每个 Web 进程只解析一次，读取失败允许后续重试。
let current: Promise<KitPreviews> | undefined;
export function publicCovers() {
  return current ??= readFile(".model-sync/public-covers/catalog-oss.json", "utf8")
    .then(raw => parsePublicCovers(raw, coverDigest))
    .catch(error => {
      current = undefined;
      if (error.code !== "ENOENT") console.error("模型封面清单校验失败");
      return {};
    });
}

export function coverKey(covers: KitPreviews, file: string) {
  const image = covers[file.slice(0,15)]?.image;
  if (!image || (coverPath + file !== image && coverPath + file !== listCover(image))) return null;
  return "mod-parts/kit-covers/" + file;
}
