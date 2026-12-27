import { pb } from "@/lib/pocketbase";

export type Suggestion = { id: string; title: string };

export function submitKitRequest(ownerId: string, title: string) {
  return pb().collection("kit_requests").create({ ownerId, title, status: "pending" });
}

export function listKitRequests() {
  return pb().collection("kit_requests").getList<Suggestion>(1, 30, {
    filter: 'status="pending"', fields: "id,title",
  });
}

export function reviewKitRequest(id: string, status: "accepted" | "rejected") {
  return pb().collection("kit_requests").update(id, { status });
}
