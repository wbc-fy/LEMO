import type PocketBase from "pocketbase";

export type Row<T> = T & {
  name: string;
  brand: string;
  images: string[];
};
export type Result<T> = {
  items: Row<T>[];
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

export function createKitTags<T extends { kitId: string; editionKey: string; head: string }>(
  client: () => PocketBase,
  businessApi: (path: string) => string,
  siteCatalog = false,
) {
  const scope = siteCatalog ? {query:{siteCatalog:"1"}} : {};
  async function load(query: Record<string, string>) {
    const r = await fetch(businessApi("/api/kit-tags?" + new URLSearchParams(query)), {
      cache: "no-store",
      headers: query.fresh ? { Authorization: client().authStore.token } : {},
    });
    if (!r.ok) throw Error();
    return r.json() as Promise<Result<T>>;
  }

  function save(row: Row<T>, action: string, data: Record<string, unknown>) {
    return client().send<{ head: string }>("/api/lemo/kit-tags", {
      method: "POST",
      body: {
        kit: row.kitId,
        edition: row.editionKey,
        head: row.head,
        action,
        ...data,
      },
      ...scope,
      requestKey: null,
    });
  }

  function listProposals(page: number) {
    return client().collection("kit_tag_proposals").getList<Proposal>(page, 10, {
      filter: 'status="pending"',
      sort: "created,id",
      ...scope,
      requestKey: null,
    });
  }

  function listTagAudits(id: string, ed: string) {
    const db = client();
    return db.collection("kit_tag_audits").getList<History>(1, 30, {
      sort: "-created,-id",
      filter: db.filter("kit={:id} && edition={:ed}", { id, ed }),
      ...scope,
      requestKey: null,
    });
  }

  return {
    load, save, listProposals, listTagAudits,
  };
}
