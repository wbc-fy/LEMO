import { kitLines, productLines } from "./kitLines";
import type { Kit } from "./types";

// 归属取自资料库的厂商、产品线和可识别的样式，不从改件标题或自由说明反推全系适配。
export const megami = "寿屋 · 女神装置";
const styles = [
  ["BUSTER DOLL", /BUSTER[\s-]*DOLL/i],
  ["PUNI☆MOFU", /PUNI[\s☆★-]*MOFU/i],
  ["朱罗", /朱罗|朱羅|\bASRA\b/i],
  ["皇巫", /皇巫|\bAUV\b/i],
  ["B1R-M", /\bB1R[\s-]?M\b/i],
  ["B1R-L", /\bB1R[\s-]?L\b/i],
  ["BULLET KNIGHTS", /BULLET[\s-]*KNIGHTS/i],
  ["DESIRE MAIDEN", /DESIRE[\s-]*MAIDEN/i],
] as const;
export const fitOptions = productLines.flatMap(line => line === megami
  ? [line, ...styles.map(([style]) => line + " · " + style)]
  : [line]);
const valid = new Set(fitOptions);
export function isFitScope(value: string) { return valid.has(value); }

export function fitLabel(scope: string) {
  return scope.split(" · ").length === 2 ? scope + " 全系" : scope;
}

export function scopeTargets(scope: string) {
  if (!isFitScope(scope)) return [];
  const [brand, line, style] = scope.split(" · ");
  return style ? [scope, brand + " · " + line] : [scope];
}

export function kitFitScopes(kit: Kit) {
  if (!kit.brand) return [];
  const scopes = kitLines(kit).map(line => kit.brand + " · " + line).filter(isFitScope);
  if (!scopes.includes(megami)) return scopes;
  // 同角色的成品雕像不沿用拼装素体。不同规格只按明确的型号标识命中。
  if (kit.productType === "成品") return [];
  const text = [kit.name, kit.englishName, kit.version, kit.productNo].join(" ").normalize("NFKC");
  return [...scopes, ...styles.filter(([, re]) => re.test(text)).map(([style]) => megami + " · " + style)];
}

export function fitsKit(part: { kitIds: string[]; fitScopes?: string[] }, kit: Kit) {
  return part.kitIds.includes(kit.id) || !!part.fitScopes?.some(scope => kitFitScopes(kit).includes(scope));
}

export function matchesScope(scope: string, term: string) {
  const clean = (s: string) => s.normalize("NFKC").replace(/[\s·☆★-]/g, "").toLowerCase()
    .replace(/megamidevice|女神裝置/g, "女神装置");
  return clean(fitLabel(scope)).includes(clean(term));
}
