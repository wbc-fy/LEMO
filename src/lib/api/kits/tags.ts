import { createKitTags } from "@lemo/model-library/tags";
import { businessApi } from "@/lib/edition/business";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb } from "@/lib/pocketbase";
import type { KitTagSnapshot } from "@/lib/kitTags/model";

export type { Proposal, History } from "@lemo/model-library/tags";
export type Row = import("@lemo/model-library/tags").Row<KitTagSnapshot>;
export type Result = import("@lemo/model-library/tags").Result<KitTagSnapshot>;
export const {
  load, save, listProposals, listTagAudits,
} = createKitTags<KitTagSnapshot>(
  () => sharedAccount ? toolPb() : pb(),
  path => businessApi(path),
);
