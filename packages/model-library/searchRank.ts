import type { Kit } from "@lemo/api-client/domain";
import { kitCodes } from "./kitProduct";

type SearchTerms = {
  searchGroups(keyword: string): string[][];
  matchesGroups(groups: string[][], values: (string | undefined)[]): boolean;
  displayKitTitle(kit: Kit): string;
};

function normalize(value = "") {
  return value.normalize("NFKC").trim().toLowerCase();
}

type Fields = { codes?: string[]; aliases?: string[]; primary: string[]; secondary?: (string | undefined)[]; description?: string };

export function createSearchRank({ searchGroups, matchesGroups, displayKitTitle }: SearchTerms) {
  function rankMatches<T>(items: T[], keyword: string, fields: (item: T) => Fields, local = false, tie?: (item: T) => number): T[] {
    const query = normalize(keyword);
    if (!query) return [];
    const groups = searchGroups(query);
    function score({ codes = [], aliases = [], primary, secondary = [], description }: Fields) {
      const ids = codes.map(normalize);
      const names = [...primary.map(normalize), ...ids];
      const tags = secondary.map(normalize);
      const text = normalize(description);
      if (ids.includes(query)) return 8;
      if (names.includes(query)) return 7;
      if (aliases.map(normalize).includes(query)) return 6;
      if (names.some(name => name.startsWith(query))) return 5;
      if (names.some(name => name.includes(query))) return 4;
      if (aliases.some(alias => normalize(alias).includes(query))) return 3.5;
      if (tags.includes(query)) return 3;
      if (tags.some(tag => tag.includes(query))) return 2;
      if (text.includes(query)) return 1;
      const values = [...names, ...aliases.map(normalize), ...tags, text];
      return matchesGroups(groups, values) ? 0.5 : 0;
    }
    return items.map(item => ({ item, score: score(fields(item)), tie: tie?.(item) ?? 0 }))
      .filter(hit => !local || hit.score > 0)
      .sort((a, b) => b.score - a.score || b.tie - a.tie)
      .map(hit => hit.item);
  }

  function rankSearchKits(kits: Kit[], keyword: string, visual?: (id: string) => number) {
    return rankMatches(kits, keyword, k => ({
      codes: [k.machineCode ?? "", k.productNo ?? "", ...kitCodes(k)],
      primary: [displayKitTitle(k), k.name, k.englishName ?? ""],
      aliases: k.aliases?.split(/[,，、;；|\n]/),
      description: k.intro,
      secondary: [k.brand, k.grade, k.scale, k.version, k.productType],
    }), false, k => visual?.(k.id) ?? 0);
  }
  return { rankMatches, rankSearchKits };
}
