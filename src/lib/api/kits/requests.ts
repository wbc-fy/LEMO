import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb, toolOwner } from "@/lib/pocketbase";

export type Suggestion = { id: string; title: string };

export function submitKitRequest(ownerId: string, title: string) {
  return (sharedAccount ? toolPb() : pb()).collection("kit_requests").create({ ownerId: sharedAccount ? toolOwner(ownerId) : ownerId, title, status: "pending" });
}

export function listKitRequests() {
  return (sharedAccount ? toolPb() : pb()).collection("kit_requests").getList<Suggestion>(1, 30, {
    filter: 'status="pending"', fields: "id,title",
  });
}

export function reviewKitRequest(id: string, status: "accepted" | "rejected") {
  return (sharedAccount ? toolPb() : pb()).collection("kit_requests").update(id, { status });
}
