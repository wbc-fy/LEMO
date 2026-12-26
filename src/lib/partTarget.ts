import { kitIntent, kitTerms, partSearchTerms, codeTerm, gradeTerm, versionTerm } from "./kitQuery";
import { kitConditions, kitSearchText } from "./kitMatching";
import { normalizeSearchTerm } from "./searchTerms";
import type { Kit } from "./types";

// 只拆已识别的配件尾词。保留型号、版本与排除条件，不将「改件」当成必含的标题词。
export function partIntent(query: string) {
  const { positive, excluded } = kitIntent(query);
  const words = kitTerms(positive);
  const parts: string[] = [];
  while (words.length > 1 && partSearchTerms.has(words[words.length - 1])) parts.unshift(words.pop()!);
  if (!parts.length) return { model: query, accessory: "" };
  const base = words.join(" ").replace(/(?:的|适配)$/, "").trim();
  if (!base) return { model: query, accessory: "" };
  return {
    model: [base, ...excluded.map(word => "-" + word)].join(" "),
    accessory: parts.filter(word => word !== "改件" && word !== "配件").join(" "),
  };
}

// 相近、简介或外观标签命中不能证明用户指定了某一款。仅核对公开卡片本身的名称与编号。
export function partCandidates(model: string, rows: Kit[]) {
  const { positive } = kitIntent(model);
  if (positive.length < 2) return [];
  const { groups, words, fullTitle, allowed } = kitConditions(model);
  return rows.filter(kit => {
    const text = kitSearchText({ ...kit, intro: "" });
    if (fullTitle(kit, text)) return true;
    if (!allowed(kit, text) || !words.every(group => group.some(term => text.includes(term)))) return false;
    const brand = normalizeSearchTerm(kit.brand ?? "");
    return groups.some(group => group.some(term => term.length > 1 && term !== brand &&
      !gradeTerm.test(term) && !versionTerm.test(term) && !/^1\/\d+$/.test(term) &&
      (codeTerm.test(term) || text.includes(term))));
  });
}

// 仅剩一项也可能只是部分命中（如「星尘」匹配「星尘级」）。自动限定需要全名或完整编号。
export function identifiesPartTarget(model: string, candidate: Kit) {
  const { positive } = kitIntent(model);
  const { fullTitle } = kitConditions(positive);
  return fullTitle(candidate, kitSearchText(candidate)) ||
    kitTerms(positive).some(term => codeTerm.test(term) || /^\d{13}$/.test(term)) ||
    !!candidate.productNo && normalizeSearchTerm(candidate.productNo) === normalizeSearchTerm(positive);
}
