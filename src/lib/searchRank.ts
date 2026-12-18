import { displayKitTitle } from "@/lib/kitText";
import { matchesGroups, searchGroups } from "@/lib/searchTerms";
import type { Kit } from "./types";

function normalize(value = "") {
  return value.normalize("NFKC").trim().toLowerCase();
}

type Fields = { primary: string[]; secondary?: (string | undefined)[]; description?: string };

export function rankMatches<T>(items: T[], keyword: string, fields: (item: T) => Fields, local = false): T[] {
  const query = normalize(keyword);
  if (!query) return [];
  const groups = searchGroups(query);
  function score({ primary, secondary = [], description }: Fields) {
    const names = primary.map(normalize);
    const tags = secondary.map(normalize);
    const text = normalize(description);
    if (names.includes(query)) return 6;
    if (names.some(name => name.startsWith(query))) return 5;
    if (names.some(name => name.includes(query))) return 4;
    if (tags.includes(query)) return 3;
    if (tags.some(tag => tag.includes(query))) return 2;
    if (text.includes(query)) return 1;
    const values = [...names, ...tags, text];
    return matchesGroups(groups, values) ? 0.5 : 0;
  }
  return items.map(item => ({ item, score: score(fields(item)) }))
    .filter(hit => !local || hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(hit => hit.item);
}

export function rankSearchKits(kits: Kit[], keyword: string) {
  return rankMatches(kits, keyword, k => ({
    primary: [displayKitTitle(k), k.name, k.machineCode ?? "", k.productNo ?? ""],
    secondary: [k.brand, k.grade, k.scale, k.version],
  }));
}
