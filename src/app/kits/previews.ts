import { headers } from "next/headers";
import { readKitPreviews } from "@/lib/kitPreviews";

export async function localKitPreviews() {
  const host = (await headers()).get("host") ?? "";
  return readKitPreviews(host, process.env.NEXT_PUBLIC_LEMO_BACKEND, process.env.LEMO_LOCAL_KIT_PREVIEWS);
}
