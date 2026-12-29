import { cabinetStatusMeta } from "@/lib/config";
import type { OwnedModel } from "@/lib/types";
import { matches as matchesFacet, type Filters } from "@lemo/cabinet/browse";

export { emptyFilters, tagOptions, type Filters } from "@lemo/cabinet/browse";
export type FacetModel = Pick<OwnedModel, "modelName" | "productLine" | "brand" | "craftNote" | "status" | "note" | "buildLog"> & { cabinetTags?: string[] };

export function matches(model: FacetModel, filters: Filters, query: string, own: boolean) {
  return matchesFacet(model, filters, query, own, own ? cabinetStatusMeta[model.status]?.label : undefined);
}
