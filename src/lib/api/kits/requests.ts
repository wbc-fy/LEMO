import { createKitRequests } from "@lemo/model-library/requests";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb, toolOwner } from "@/lib/pocketbase";

export type { Suggestion } from "@lemo/model-library/requests";
export const {
  submitKitRequest, listKitRequests, reviewKitRequest,
} = createKitRequests(
  () => sharedAccount ? toolPb() : pb(),
  id => sharedAccount ? toolOwner(id) : id,
);
