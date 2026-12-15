import { headers } from "next/headers";
import { modelSnapshot } from "@/lib/modelSnapshot.server";
import { isLocalPreview, readKitPreviews } from "@/lib/kitPreviews";

export async function localKitPreviews() {
  const host = (await headers()).get("host") ?? "";
  const backend = process.env.NEXT_PUBLIC_LEMO_BACKEND;
  if (!isLocalPreview(host, backend)) return {};
  const { products } = await modelSnapshot();
  const previews = readKitPreviews(host, backend, process.env.LEMO_LOCAL_KIT_PREVIEWS, products.map(p => p.kit));
  for (const { kit, image } of products) {
    if (kit.brand === "摩动核" && image) previews[kit.id] = { image, page:kit.sourceUrl, site:"摩动核" };
  }
  return previews;
}
