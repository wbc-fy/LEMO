import { cache } from "react";
import { readFile } from "node:fs/promises";
import { coverDigest, parsePublicCovers } from "@/lib/publicKitCovers";
import { headers } from "next/headers";
import { modelSnapshot } from "@/lib/modelSnapshot.server";
import { isLocalPreview, readKitPreviews } from "@/lib/kitPreviews";

export async function localKitPreviews() {
  const host = (await headers()).get("host") ?? "";
  const backend = process.env.NEXT_PUBLIC_LEMO_BACKEND;
  if (!isLocalPreview(host, backend)) return {};
  const { products } = await modelSnapshot();
  const previews = readKitPreviews(host, backend, process.env.LEMO_LOCAL_KIT_PREVIEWS, products.map(p => p.kit));
  for (const { kit, image, imagePage } of products) {
    // 独立核对的商品图优先于目录图，旧版说明书缩略图无法在站内加载。
    if (previews[kit.id] || !image || (kit.sourceUrl?.startsWith("https://manual.bandai-hobby.net/") && !imagePage)) continue;
    previews[kit.id] = { image, page:imagePage ?? kit.sourceUrl, site:imagePage ? "BANDAI SPIRITS" : kit.brand === "万代" ? "万代食玩" : kit.brand };
  }
  return previews;
}

export const kitCovers = cache(async function kitCovers() {
  await headers(); // 运行时读取挂载文件，构建时不打包公开清单或本地预览。
  if (process.env.NEXT_PUBLIC_LEMO_BACKEND === "mock") return localKitPreviews();
  try {
    return parsePublicCovers(await readFile(".model-sync/public-covers/catalog.json", "utf8"), coverDigest);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("模型封面清单校验失败");
    return {};
  }
});
