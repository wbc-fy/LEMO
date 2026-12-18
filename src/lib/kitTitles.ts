import type { Kit } from "./types";

export type KitTitles = Record<string, { name: string; brand: string; sourceUrl: string; title: string }>;

export function withKitTitle(kit: Kit, entries: KitTitles): Kit {
  const row = entries[kit.id];
  return row && row.name === kit.name && row.brand === kit.brand && row.sourceUrl === kit.sourceUrl
    ? { ...kit, localizedName: row.title } : kit;
}

export function matchesTitle(keyword: string, titles: KitTitles) {
  const terms = keyword.match(/[一-龥]+/g);
  return !!terms && Object.values(titles).some(row => terms.some(term => row.title.includes(term)));
}
