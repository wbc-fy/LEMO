import { kitIntent, kitTerms, partSearchTerms, gradeTerm, codeTerm, versionTerm } from "./kitQuery";

export type Budget = { min: number; max: number };
export type ModelFilter = { keyword: string; budget?: Budget; recent?: boolean; origin?: "国内" | "海外" };

// 价格必须有明确的金额语境，不能切走 1/144、RX-78-2、版本、条码或商品编号。
const amount = String.raw`\d{1,6}(?:\.\d{1,2})?`;
const yuan = "(?:元|块钱|块|人民币)?";
const price = new RegExp(
  "(?<![a-z0-9./-])(?:(?:预算\\s*)?¥?(" + amount + ")\\s*" + yuan + "\\s*(?:到|至|[-~])\\s*(" + amount + ")\\s*(?:元|块钱|块|人民币)" +
  "|(?:预算\\s*)?¥?(" + amount + ")\\s*" + yuan + "\\s*(以内|以下|以上|起步)" +
  "|(不超过|最多|至少|低于|高于|预算|<=|>=|≤|≥|<|>)\\s*¥?\\s*(" + amount + ")(?![\\d./a-z-])\\s*" + yuan + ")(?:的)?", "gi");
const cents = (s: string) => Math.round(Number(s) * 100);
const recent = /(?:最近|近期|近30天|最近30天)发售(?:的)?/;
// 「国内价格」「海外代购」描述渠道，只有明确修饰商品或品牌的词才限定厂商归属。
const originTerm = /(?:^|\s)(国产|国内品牌|海外品牌)(?:的)?(?=\s|$|机甲|机娘|模型|手办|拼装|高达)/;

function bounds(m: RegExpMatchArray): Budget {
  if (m[1]) return { min: cents(m[1]), max: cents(m[2]) };
  const n = cents(m[3] || m[6]);
  const op = m[4] || m[5];
  if (/^(以上|起步|至少|高于|>|>=|≥)$/.test(op)) return { min: n + Number(op === "高于" || op === ">"), max: Infinity };
  return { min: 0, max: n - Number(op === "低于" || op === "<") };
}

export function searchIntent(query: string) {
  const input = query.normalize("NFKC").trim();
  let budget: Budget | undefined;
  const filters: { label: string; term: string }[] = [];
  for (const m of input.matchAll(price)) {
    const range = bounds(m);
    budget = { min: Math.max(budget?.min ?? 0, range.min), max: Math.min(budget?.max ?? Infinity, range.max) };
    const term = m[0].replace(/的$/, "").trim();
    filters.push({ label: term, term });
  }
  const released = recent.test(input);
  if (released) filters.push({ label: "近30天发售", term: "近30天发售" });
  const base = input.replace(price, " ").replace(recent, " ").trim();
  const brand = originTerm.exec(base)?.[1];
  if (brand) filters.push({ label: brand, term: brand });
  const keyword = base.replace(originTerm, " ").trim().replace(/\s+/g, " ");
  const filter: ModelFilter | undefined = filters.length ? { keyword, budget, recent: released,
    origin: !brand ? undefined : brand === "海外品牌" ? "海外" : "国内" } : undefined;
  const { positive, excluded } = kitIntent(keyword);
  const words = kitTerms(positive);
  const accessory = partSearchTerms.has(words.at(-1) ?? "");
  const notes = /(?:教程|制作过程|制作笔记|评测|测评|攻略)$/.test(keyword);
  const model = words.some(w => codeTerm.test(w) || gradeTerm.test(w) || versionTerm.test(w) ||
    /^(万代|寿屋|女神装置|强自|元祖|机娘|机甲|高达|1\/\d+)$/.test(w));
  // 仅在有可拆分的明确条件时展示，普通标题或人名保留原样。
  const terms = [...words.map(term => ({ label: term, term })),
    ...excluded.map(word => ({ label: "排除 " + word, term: "-" + word })), ...filters];
  const chips = filter || (terms.length > 1 && (model || accessory || notes || excluded.length)) ? terms : [];
  return { filter, chips, accessory, notes, model };
}

export function withoutCondition(chips: ReturnType<typeof searchIntent>["chips"], index: number) {
  return chips.filter((_, i) => i !== index).map(c => c.term).join(" ");
}

export function userKeyword(query: string) {
  return query.replace(/^[@＠](?=\S)/, "");
}

export function firstGroup(query: string, user?: { name: string; handle?: string }, selected = false):
  "users" | "parts" | "notes" | "models" {
  const { filter, accessory, notes, model } = searchIntent(query);
  const key = userKeyword(query).toLowerCase();
  if (filter) return "models";
  if (key !== query.toLowerCase()) return "users";
  if (selected || accessory) return "parts";
  if (notes) return "notes";
  if (!model && user && [user.name, user.handle].some(v => v?.toLowerCase() === key)) return "users";
  return "models";
}
