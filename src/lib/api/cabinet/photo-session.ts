import { pb, toolToken } from "@/lib/pocketbase";
import { sharedAccount } from "@/lib/api/core/site-routing";
export const photoToken = () => sharedAccount ? toolToken() : pb().authStore.token;

export function needsPhotoTicket(url: string) {
  return url.endsWith("#lemo-review") || (sharedAccount && url.startsWith("/api/cabinet/photos?"));
}
