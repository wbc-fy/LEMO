import words from "./knowledge/appearance-words.json";
import { terms as visualTerms } from "./knowledge/flash-schema.mjs";
import { featureWords } from "./knowledge/kit-chinese";

const known = new Set<string>(visualTerms);
export const normalizeSearchTerm = (text: string) => text.normalize("NFKC").toLowerCase().trim();
const phrases = new Map<string, string[]>();
for (const [key, names] of Object.entries(words)) {
  for (const word of [key, ...names]) {
    // 只使用词表的直接同义关系，不把相关特征互相推断。
    const group = featureWords(word);
    if (group.length > 1) phrases.set(normalizeSearchTerm(word), group);
  }
}
// 玩家口语与厂商系列名。品类单独成组，不能用外观词替代品类。
const mechaGirlTerms = ["机娘", "鸡娘", "機娘", "机甲娘", "机甲少女", "女神装置", "メガミデバイス",
  "Frame Arms Girl", "Megami Device", "Mecha Girl", "30MS", "30 Minutes Sisters"];
for (const word of ["机娘", "鸡娘", "機娘", "机甲娘"]) phrases.set(word, mechaGirlTerms);

const compounds = [...phrases.keys(), ...known].filter(word => /^[\u3400-\u9fff]{2,}$/.test(word))
  .sort((a, b) => b.length - a.length);
const multiWord = [...phrases.keys()].filter(word => word.includes(" ")).sort((a, b) => b.length - a.length);

// 仅在整串可解释时拆分连写特征，避免从品牌、标题里擅自删词。
function splitTraits(input: string) {
  if (phrases.has(normalizeSearchTerm(input)) || known.has(input) || !/^[\u3400-\u9fff]{4,32}$/.test(input)) return [input];
  const result: string[] = [];
  let rest = input;
  while (rest) {
    const part = compounds.find(word => rest.startsWith(word)) ?? /^(机娘|机甲|改件|模型|手办|高达)/.exec(rest)?.[0];
    if (!part) return [input];
    result.push(part);
    rest = rest.slice(part.length);
  }
  return result;
}

export function searchGroups(keyword: string) {
  const text = keyword.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (!text) return [];
  if (text.length > 160) return [[text]];
  const tokens: string[] = [];
  let rest = text;
  while (rest) {
    const lower = rest.toLowerCase();
    const phrase = multiWord.find(word => lower === word || lower.startsWith(word + " "));
    const next = rest.slice(0, phrase?.length ?? rest.split(" ", 1)[0].length);
    tokens.push(...splitTraits(next));
    rest = rest.slice(next.length).trimStart();
  }
  const groups = new Map<string, string[]>();
  for (const token of tokens) {
    const aliases = phrases.get(normalizeSearchTerm(token)) ?? [];
    const key = normalizeSearchTerm(aliases[0] ?? token);
    if (!groups.has(key)) groups.set(key, [...new Set([token, ...aliases])]);
  }
  return groups.size > 6 ? [[text]] : [...groups.values()];
}

export const hasTraits = (groups: string[][]) =>
  groups.some(group => group.length > 1 || known.has(group[0]));

// PB 的过滤表达式有长度限制。相同字段内，短词已能命中包含它的长词。
function substrings(group: string[]) {
  const unique = [...new Set(group.map(s => s.toLowerCase()))];
  return group.filter((word, i) => {
    const value = word.toLowerCase();
    return group.findIndex(s => s.toLowerCase() === value) === i &&
      !unique.some(other => other !== value && value.includes(other));
  });
}

// 多个特征平分 PB 表达式预算，先保留每组原词和标准词，再轮流补别名。
export function pbGroups(groups: string[][], budget = 20) {
  const options = groups.map(group => [...new Set([group[0], ...substrings(group)])]);
  const selected = options.map(group => [group[0]]);
  let left = Math.max(0, budget - groups.length);
  for (let i = 1; left && options.some(group => group.length > i); i++) {
    for (const [index, group] of options.entries()) {
      if (!left) break;
      if (group[i]) {
        selected[index].push(group[i]);
        left--;
      }
    }
  }
  return selected;
}

export function matchesGroups(groups: string[][], values: (string | undefined)[]) {
  const fields = values.map(value => normalizeSearchTerm(value ?? ""));
  return groups.every(group => group.some(term => {
    const needle = normalizeSearchTerm(term);
    return fields.some(field => field.includes(needle));
  }));
}
