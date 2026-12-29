import { businessApi } from "@/lib/edition/business";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb } from "@/lib/pocketbase";
import type { KitTagSnapshot } from "@/lib/kitTags/model";

export type Row = KitTagSnapshot & {
  name: string;
  brand: string;
  images: string[];
};
export type Result = {
  items: Row[];
  total: number;
  conflicts: number;
  ai: number;
  acceptedAI: number;
  rejectedAI: number;
  verified: number;
  rejected: number;
};
export type Proposal = {
  id: string;
  kit: string;
  edition: string;
  note: string;
  image: string;
  payload: string;
};
export type History = {
  id: string;
  action: string;
  created: string;
  reason: string;
  before: string;
  after: string;
  actor: string;
};

export async function load(query: Record<string, string>) {
  const r = await fetch(businessApi("/api/kit-tags?" + new URLSearchParams(query)), {
    cache: "no-store",
    headers: query.fresh ? { Authorization: (sharedAccount ? toolPb() : pb()).authStore.token } : {},
  });
  if (!r.ok) throw Error();
  return r.json() as Promise<Result>;
}

export function save(row: Row, action: string, data: Record<string, unknown>) {
  return (sharedAccount ? toolPb() : pb()).send<{ head: string }>("/api/lemo/kit-tags", {
    method: "POST",
    body: {
      kit: row.kitId,
      edition: row.editionKey,
      head: row.head,
      action,
      ...data,
    },
    requestKey: null,
  });
}

export function listProposals(page: number) {
  return (sharedAccount ? toolPb() : pb()).collection("kit_tag_proposals").getList<Proposal>(page, 10, {
    filter: 'status="pending"',
    sort: "created,id",
    requestKey: null,
  });
}

export function listTagAudits(id: string, ed: string) {
  const db = (sharedAccount ? toolPb() : pb());
  return db.collection("kit_tag_audits").getList<History>(1, 30, {
    sort: "-created,-id",
    filter: db.filter("kit={:id} && edition={:ed}", { id, ed }),
    requestKey: null,
  });
}
