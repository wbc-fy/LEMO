import { isFitScope, fitLabel, fitsKit } from "./modPartFits";
import type { Kit, ModPart } from "./types";

export function kitLabel(kit: Kit) {
  return [kit.brand, kit.grade === "other" ? "" : kit.grade, kit.name, kit.scale].filter(Boolean).join(" · ");
}

export function kitUrl(id: string) {
  if (isFitScope(id)) return "/mod-parts?scope=" + encodeURIComponent(id);
  return id ? "/mod-parts?kit=" + encodeURIComponent(id) : "/mod-parts";
}

export function certifiedDesignersUrl(discovery: string) {
  return discovery + (discovery.includes("?") ? "&" : "?") + "channel=certified";
}

// 只认柜主主动选择的资料库 ID，删除的藏品不再参与匹配。
export function activeKitIds(links: Map<string, string>, models: { id: string }[]) {
  return new Set(models.flatMap(({ id }) => links.has(id) ? [links.get(id)!] : []));
}

export function fitSummary(part: Pick<ModPart, "kitIds" | "fitText" | "fitScopes">, kits: Map<string, Kit>, owned: Set<string>) {
  const ids = part.kitIds.filter(id => kits.has(id));
  const match = ids.find(id => owned.has(id));
  if (match) return "展柜适配 · " + kits.get(match)!.name;
  if (part.fitScopes?.length) {
    for (const kit of kits.values()) if (owned.has(kit.id) && fitsKit(part, kit)) return "展柜适配 · " + kit.name;
    const count = part.fitScopes.length + ids.length;
    return fitLabel(part.fitScopes[0]) + (count > 1 ? " 等 " + count + " 项" : "");
  }
  if (part.fitText?.trim()) return part.fitText.trim();
  if (!ids.length) return "未标注适配机体";
  return kits.get(ids[0])!.name + (ids.length > 1 ? " 等 " + ids.length + " 款" : "");
}
