import { useMemo, useState } from "react";
import { identifiesPartTarget, partCandidates, partIntent } from "@/lib/partTarget";
import { useKitResults, type KitResults } from "./useKitResults";

export function usePartTarget(query: string, kits: KitResults, incomplete = false) {
  const { model, accessory } = useMemo(() => partIntent(query), [query]);
  // 普通型号查询复用同页结果。带配件的组合词单独查机体，避免改变模型分区的原词结果。
  const lookup = useKitResults(model === kits.query ? "" : model, true, kits.site);
  const source = model === kits.query ? kits : lookup;
  const candidates = useMemo(() => source.kind === "exact" && source.page
    ? partCandidates(model, source.items) : [], [model, source.kind, source.items, source.page]);
  const [choice, choose] = useState<{ query: string; id: string; site: KitResults["site"] }>();
  const auto = !incomplete && !source.snapshot?.partial && source.total === 1 && candidates[0] && identifiesPartTarget(model, candidates[0]);
  const id = choice?.query === query && choice.site === kits.site ? choice.id : auto ? candidates[0].id : "";
  const selected = candidates.find(kit => kit.id === id);
  return {
    candidates, selected, model, accessory, partial: source.snapshot?.partial, retry:source.retry,
    pick: (id: string) => choose({ query, id, site: kits.site }),
    more: source.kind === "exact" && source.more, load: source.next, loading: source.loading, error: source.error,
  };
}
