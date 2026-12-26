import { cabinetStatusMeta } from "@/lib/config";
import type { OwnedModel } from "@/lib/types";

export type FacetModel = Pick<OwnedModel, "modelName" | "productLine" | "brand" | "craftNote" | "status" | "note" | "buildLog"> & { cabinetTags?:string[] };
export type Filters = Record<"statuses" | "brands" | "tags", string[]>;
export const emptyFilters: Filters = { statuses: [], brands: [], tags: [] };

export function matches(model: FacetModel, filters: Filters, query: string, own: boolean) {
  const { statuses, brands, tags } = filters;
  if (statuses.length && !statuses.includes(model.status)) return false;
  if (brands.length && !brands.includes(model.brand ?? "")) return false;
  const fields = [model.modelName, model.craftNote, model.productLine,...(model.cabinetTags||[])];
  const includes = (term: string) => fields.some(text => text?.toLowerCase().includes(term.toLowerCase()));
  if (tags.length && !tags.some(includes)) return false;
  if (!query.trim()) return true;
  fields.push(model.brand);
  if (own) fields.push(cabinetStatusMeta[model.status]?.label, model.note, ...(model.buildLog ?? []));
  return includes(query.trim());
}

// 只从可公开的名称与制作说明中提取关键词，不将私人笔记带到筛选项中。
export function tagOptions(models: FacetModel[]) {
  const tags = new Set<string>();
  for (const model of models) {
    model.cabinetTags?.forEach(t=>tags.add(t));
    if (model.productLine) tags.add(model.productLine);
    const text = [model.modelName, model.craftNote].join(" ");
    for (const tag of text.match(/#[\p{L}\p{N}_-]+|机甲|手办|车模|跑车|坦克|舰船|飞机|高达|限定版|典藏版|GK/gu) ?? []) {
      tags.add(tag);
    }
  }
  return [...tags];
}
