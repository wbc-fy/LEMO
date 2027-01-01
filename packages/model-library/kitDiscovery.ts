import type { Kit } from "@lemo/api-client/domain";
import type { createKitQuery } from "./kitQuery";
import type { createKitText } from "./kitText";
import type { createKitMatching } from "./kitMatching";
import { kitCodes } from "./kitProduct";

export type MatchKind = "exact" | "similar" | "suggested";
export type Candidate = { kit: Kit; text: string; phonetic?: string };
export type Facet = Pick<Kit, "id" | "brand" | "grade" | "scale" | "productType" | "releaseDate"> & { lookKey?: string };
export const sortOptions = [
  { value: "", label: "为你推荐" },
  { value: "low", label: "价格从低到高" },
  { value: "high", label: "价格从高到低" },
  { value: "new", label: "发售从新到旧" },
  { value: "old", label: "发售从旧到新" },
] as const;
export type LibrarySort = typeof sortOptions[number]["value"];

export type SearchMatch = { scores?: Record<string,number>; rows: Kit[]; kind: MatchKind; correction?: string };

// 只展示当前候选实际具备的筛选项，点击后仍走同一查询链路。
export type KitHints = { correction?: string; filters: string[]; related: string[] };

export type Interests = Map<string, number>;
type Watch = { wishes: { id: string }[]; brands: { name: string }[] };
export type Taste<W extends Watch = Watch> = { looks?: ReadonlyMap<string, number>; previous?: ReadonlySet<string>; seed: number; watch: W; owned: Set<string>; interests?: Interests; interestWeight?: number };

export type RankingTools = {
  kitFeatures: (kit: Facet) => string[];
  randomScore: (seed: number, id: string) => number;
  releaseDays: (date: string | undefined, day: string) => number | null;
};

type DiscoveryTools = RankingTools & Pick<ReturnType<typeof createKitQuery>,
  "correctKitQuery" | "gradeTerm" | "kitIntent" | "kitTerms" | "normalizeCodes" | "specialEdition"> & Pick<ReturnType<typeof createKitText>,
  "displayKitTitle" | "kitNameAliases"> & Pick<ReturnType<typeof createKitMatching>,
  "kitConditions"> & {
  normalizeSearchTerm: (text: string) => string;
  visitAffinity: (keys: string[], scores?: Interests) => number;
};

export function createKitDiscovery<W extends Watch = Watch>({
  visitAffinity, kitFeatures, randomScore, displayKitTitle, kitNameAliases, kitConditions,
  correctKitQuery, gradeTerm, kitIntent, kitTerms, normalizeCodes, specialEdition,
  normalizeSearchTerm, releaseDays,
}: DiscoveryTools) {
  function identity(kit: Kit) {
    return normalizeSearchTerm([displayKitTitle(kit), kit.name, kit.englishName,
      kit.aliases, kit.machineCode, kit.productNo, ...kitNameAliases(kit)].join("\0"));
  }

  // 明确点名的机体不能在相近结果里当成可省略的特征，或把「强自高达」纠成「强袭高达」。
  const entityName = /^(处刑者|处刑人|元祖|元祖高达|强自|强自高达|自由高达|强袭高达|强袭自由|强袭自由高达|全能强袭自由高达|扎古|沙扎比)$/;
  const hasEntityName = (group: string[]) => group.some(term => entityName.test(term));

  // 只允许一个汉字的编辑距离，避免单字重叠把随机输入变成一整页推荐。
  function closeName(query: string, title: string) {
    for (const word of title.match(/[一-龥]{3,}/g) ?? []) {
      if (Math.abs(query.length - word.length) > 1) continue;
      let i = 0;
      while (i < query.length && query[i] === word[i]) i++;
      if (query.slice(i + Number(query.length >= word.length)) === word.slice(i + Number(word.length >= query.length))) return true;
    }
    return false;
  }

  function relevance(kit: Kit, groups: string[][], query: string) {
    const title = normalizeSearchTerm(displayKitTitle(kit).split(" · ")[0]);
    const names = [title, normalizeSearchTerm(kit.name), normalizeSearchTerm(kit.englishName ?? "")];
    const codes = [kit.machineCode, kit.productNo, ...kitCodes(kit)];
    if (codes.some(code => code && normalizeSearchTerm(normalizeCodes(code)) === query)) return 10000;
    if (names.includes(query)) return 9000;
    const aliases = [...kitNameAliases(kit), ...(kit.aliases?.split(/[,，、;；|\n]/) ?? [])].map(normalizeSearchTerm);
    const intro = normalizeSearchTerm(kit.intro ?? "");
    let score = aliases.includes(query) ? 300 : 0;
    for (const group of groups) {
      if (group.some(term => names.some(name => name.includes(term)))) score += 100;
      else if (group.some(term => aliases.includes(term))) score += 90;
      else if (group.some(term => aliases.some(alias => alias.includes(term)))) score += 60;
      else if (group.some(term => [kit.brand, kit.scale, kit.grade, kit.version].some(field => field?.toLowerCase() === term))) score += 40;
      else if (intro && group.some(term => intro.includes(term))) score += 25;
      // 名称相互包含的不同机体要区分，尤其是自由、强袭自由和全能强袭自由。
      if (group.includes("自由高达") && /强袭自由|strike freedom/i.test(title)) score -= 45;
      if (group.includes("强袭自由") && /(?:全能|惊异|完美|mighty|amazing|perfect)\s*(?:强袭自由|strike freedom)/i.test(title)) score -= 30;
    }
    if (specialEdition.test([title, kit.name, kit.version].join(" ")) && !specialEdition.test(query)) score -= 15;
    return score;
  }

  function selectKits(pool: Candidate[], keyword: string, suggest: boolean, visual?: (id: string) => number, withScores = false): SearchMatch {
    if (!keyword.trim()) return { rows: pool.map(row => row.kit), kind: "exact" };
    function rankedRows(hits: {kit:Kit; score:number}[], kind:MatchKind): SearchMatch {
      const match: SearchMatch = {rows:hits.map(hit => hit.kit), kind};
      if (withScores) match.scores = Object.fromEntries(hits.map(hit => [hit.kit.id,hit.score]));
      return match;
    }
    const { groups, words, allowed, fullTitle } = kitConditions(keyword);
    const query = normalizeSearchTerm(normalizeCodes(keyword));
    const titles = new Set<Kit>();
    const eligible = pool.filter(({ kit, text }) => {
      if (fullTitle(kit, text)) titles.add(kit);
      return titles.has(kit) || allowed(kit, text);
    });
    let exact = eligible.filter(({ kit, text, phonetic }) => titles.has(kit) || words.every(group => group.some(term =>
      text.includes(term) || (/^[a-z]{3,}$/.test(term) && phonetic?.includes(term)))));
    // 处刑者等商品名也可能是其他角色简介中的普通名词。确有同名商品时优先保留名称命中。
    const entity = words.find(hasEntityName);
    if (entity && exact.length > 1) {
      const named = exact.filter(({ kit }) => {
        if (titles.has(kit)) return true;
        const head = identity(kit);
        return entity.some(term => head.includes(term));
      });
      if (named.length) exact = named;
    }
    if (exact.length || !suggest || !words.length || groups.some(([term]) => /^\d{13}$/.test(term))) {
      const ranked = exact.map(({ kit }) => ({ kit, score: titles.has(kit) ? 9000 : relevance(kit, groups, query), tie: visual?.(kit.id) ?? 0 }));
      ranked.sort((a, b) => b.score - a.score || b.tie - a.tie);
      return rankedRows(ranked, "exact");
    }
    const correction = correctKitQuery(keyword);
    if (correction !== keyword) {
      const corrected = selectKits(pool, correction, false, visual, withScores);
      if (corrected.rows.length) return { ...corrected, correction, kind: "similar" };
    }

    // 允许组合特征缺一项。品牌、机体编号、版本和排除词不可放宽。
    const near: { kit: Kit; score: number }[] = [];
    for (const { kit, text } of eligible) {
      const missing = words.filter(group => !group.some(term => text.includes(term)));
      if (missing.length !== 1) continue;
      const term = missing[0][0];
      if (hasEntityName(missing[0]) || /^(万代|寿屋|初音|限定版|拼装|成品|机娘|鸡娘|机甲|女神装置)$/.test(term)) continue;
      const typo = /^[一-龥]{3,24}$/.test(term) && closeName(term, identity(kit));
      if (!typo && !(words.length >= 3 && missing[0].length > 1)) continue;
      near.push({ kit, score: relevance(kit, groups, query) + (typo ? 100 : 0) });
    }
    near.sort((a,b) => b.score - a.score);
    return rankedRows(near.slice(0, 12), near.length ? "similar" : "exact");
  }

  function kitHints({ rows, correction }: SearchMatch, keyword: string): KitHints {
    const related = new Set<string>();
    const base = correction || keyword;
    const add = (term?: string) => {
      if (term && term.length <= 50 && term.length > 1 && normalizeSearchTerm(term) !== normalizeSearchTerm(base))
        related.add(term);
    };
    for (const kit of rows.slice(0, 5)) {
      add(kit.machineCode || kit.name.match(/\bRX-\d+-\d+\b/i)?.[0]);
      for (const alias of kitNameAliases(kit)) if (alias.length > 1 && /[一-龥]/.test(alias)) add(alias);
    }
    if (!rows.length) {
      const terms = kitTerms(kitIntent(base).positive);
      for (const term of terms) if (/[一-龥]/.test(term)) add(term);
    }
    return { correction, filters: kitRefinements(rows, base), related: [...related].slice(0, 4) };
  }

  function kitRefinements(rows: Kit[], keyword: string) {
    const counts = new Map<string, number>();
    for (const kit of rows) {
      const grade = kit.grade && gradeTerm.test(kit.grade) ? kit.grade : kit.name.match(/^(MGEX|MG|RG|HG|PG)\b/i)?.[0];
      const version = (kit.version || kit.name).match(/(?:ver\.?\s*|^)(\d+\.\d+)(?!\d)/i)?.[1];
      const values = [grade, kit.scale, kit.productType, kit.brand, version];
      for (const value of values) if (value && !keyword.toLowerCase().includes(value.toLowerCase()))
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts].filter(([term, n]) => n < rows.length && keyword.length + term.length < 160).sort((a,b) => b[1] - a[1]).slice(0, 6).map(([value]) => value);
  }

  // 每次浏览固定一个种子。只在本机将关注厂商、想买和展柜型号转换为偏好。
  function orderLibrary(rows: Facet[], sort: LibrarySort, taste: Taste<W>, prices: Record<string, number> = {}) {
    const descending = sort === "new" || sort === "high";
    if (sort) {
      const values = rows.map(kit => ({
        kit, value: sort === "low" || sort === "high" ? prices[kit.id] || null : releaseDays(kit.releaseDate, "1970-01-01"),
      }));
      return values.sort((a,b) => {
        if (a.value === null || b.value === null) {
          return Number(a.value === null) - Number(b.value === null) || a.kit.id.localeCompare(b.kit.id);
        }
        return (a.value - b.value) * (descending ? -1 : 1) || a.kit.id.localeCompare(b.kit.id);
      }).map(row => row.kit);
    }
    const { watch, owned, seed } = taste;
    const wished = new Set(watch.wishes.map(w => w.id));
    const brands = new Set(watch.brands.map(b => b.name));
    const affinity = [new Map<string, number>(), new Map<string, number>(), new Map<string, number>(), new Map<string, number>()];
    const features = (kit: Facet) => [kit.brand, kit.grade === "other" ? "" : kit.grade, kit.scale, kit.productType];
    for (const kit of rows) {
      const weight = wished.has(kit.id) ? 2 : owned.has(kit.id) ? 1 : 0;
      if (weight) features(kit).forEach((key, i) => {
        if (key) affinity[i].set(key, (affinity[i].get(key) ?? 0) + weight);
      });
    }
    return rows.map(kit => {
      let score = visitAffinity(kitFeatures(kit), taste.interests);
      if (!owned.has(kit.id)) score += taste.looks?.get(kit.id) ?? 0;
      if (kit.brand && brands.has(kit.brand)) score += 0.55;
      if (wished.has(kit.id)) score += 0.65;
      if (owned.has(kit.id)) score -= 0.5;
      features(kit).forEach((key, i) => {
        if (key) score += [0.36, 0.2, 0.12, 0.09][i] * Math.min(1, (affinity[i].get(key) ?? 0) / 2);
      });
      return { kit, repeated: Number(taste.previous?.has(kit.id) ?? false), score: randomScore(seed, kit.id) + score * (taste.interestWeight ?? 100) / 100 };
    }).sort((a,b) => a.repeated - b.repeated || b.score - a.score || a.kit.id.localeCompare(b.kit.id)).map(row => row.kit);
  }

  return {
    selectKits, kitHints, orderLibrary,
  };
}
