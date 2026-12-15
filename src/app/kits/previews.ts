import { headers } from "next/headers";
import { modelSnapshot } from "@/lib/modelSnapshot.server";
import { isLocalPreview, readKitPreviews } from "@/lib/kitPreviews";

export async function localKitPreviews() {
  const host = (await headers()).get("host") ?? "";
  const backend = process.env.NEXT_PUBLIC_LEMO_BACKEND;
  const previews = readKitPreviews(host, backend, process.env.LEMO_LOCAL_KIT_PREVIEWS);
  if (isLocalPreview(host, backend)) {
    for (const { kit, image } of (await modelSnapshot()).products) {
      previews[kit.id] = { image, page:kit.sourceUrl, site:kit.brand === "摩动核" ? "摩动核" : "Hpoi" };
    }
  }
  return previews;
}
