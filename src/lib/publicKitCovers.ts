import { createHash } from "node:crypto";
import type { KitPreviews } from "./kitPreviews";

// 仅接受已逐款匹配的公开批次。更新图源时连同清单摘要一起复核。
export const coverDigest = "d99485ba37a09c21bc4cb41bd8344497b486a9d49f2e26012dbe99b9ee65dfa3";

function publicLink(value: string) {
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
    const { brand, name, productNo, site, image, page } = rows[id];
    if (!/^[a-z0-9]{15}$/.test(id) || ![brand,name,site,image,page].every(v => typeof v === "string" && v.trim()) ||
        typeof productNo !== "string" || !publicLink(image) || !publicLink(page)) throw Error("封面清单字段无效");
    covers[id] = { site, image, page, identity: { brand, name, productNo } };
  }
  return covers;
}
