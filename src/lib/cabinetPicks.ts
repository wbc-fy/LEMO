import { fitsKit } from "./modPartFits";
import type { Kit, ModPart } from "./types";

// 标题、适配说明和相似款都不能证明适配。只看当前批的公开型号。
export function cabinetPicks(kits: Kit[], parts: ModPart[]) {
  const seen = new Set<string>();
  return parts.flatMap(part => {
    if (seen.has(part.id) || part.status !== "published") return [];
    const exact = kits.find(kit => part.kitIds.includes(kit.id));
    const kit = exact ?? kits.find(item => fitsKit(part, item));
    if (!kit) return [];
    seen.add(part.id);
    return [{ part, kit, exact: !!exact }];
  }).sort((a, b) => Number(b.exact) - Number(a.exact) || (b.part.likeCount ?? 0) - (a.part.likeCount ?? 0));
}
