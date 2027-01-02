import type PocketBase from "pocketbase";

export type Suggestion = { id: string; title: string };

export function createKitRequests(
  client: () => PocketBase,
  owner: (id: string) => string,
) {
  function submitKitRequest(ownerId: string, title: string) {
    return client().collection("kit_requests").create({ ownerId: owner(ownerId), title, status: "pending" });
  }

  function listKitRequests() {
    return client().collection("kit_requests").getList<Suggestion>(1, 30, {
      filter: 'status="pending"', fields: "id,title",
    });
  }

  function reviewKitRequest(id: string, status: "accepted" | "rejected", match?: {id:string;name:string}) {
    if (status === "accepted" && !match) throw Error("请先核对收录型号");
    return client().collection("kit_requests").update(id, match
      ? {status, matchedKit:match.id, matchedName:match.name} : {status});
  }

  return {
    submitKitRequest, listKitRequests, reviewKitRequest,
  };
}
