import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fitOptions, fitsKit, kitFitScopes, matchesScope, megami, scopeTargets } from "../../src/lib/modPartFits";
import { fitSummary, kitUrl } from "../../src/lib/kitMarket";
import { buildPartsFilter } from "../../src/lib/api/modparts";
import { filterMarket } from "../../src/features/modparts/MarketParts";

const doll = megami + " · BUSTER DOLL";
const kit = { id: "new", name: "BUSTER DOLL PALADIN", brand: "寿屋", productType: "拼装" };

describe("改件产品线关联", () => {
  it("迁移白名单与可选项一致，无重复", () => {
    const migration = readFileSync("backend/pb_migrations/1799950000_mod_part_fit_scopes.js", "utf8");
    const lines = readFileSync("backend/pb_migrations/1799980000_catalog_lines.js", "utf8");
    const more = readFileSync("backend/pb_migrations/1799990000_catalog_lines.js", "utf8");
    const latest = readFileSync("backend/pb_migrations/1800000000_catalog_lines.js", "utf8");
    const domestic = readFileSync("backend/pb_migrations/1800010600_catalog_lines.js", "utf8");
    const mecha = readFileSync("backend/pb_migrations/1800010900_catalog_lines.js", "utf8");
    const popular = readFileSync("backend/pb_migrations/1800011200_catalog_lines.js", "utf8");
    const nuke = readFileSync("backend/pb_migrations/1800011600_catalog_lines.js", "utf8");
    const social = readFileSync("backend/pb_migrations/1800011700_catalog_lines.js", "utf8");
    const allowed = [migration,lines,more,latest,domestic,mecha,popular,nuke,social].flatMap(s => [...s.matchAll(/^  "(.+)",/gm)].map(m => m[1]));
    expect(allowed.sort()).toEqual([...fitOptions].sort());
    expect(new Set(fitOptions).size).toBe(fitOptions.length);
  });
  it("新入库机体自动继承全系和本样式，不扩散到同名成品、其他厂牌或其他样式", () => {
    expect(kitFitScopes(kit)).toEqual([megami, doll]);
    expect(kitFitScopes({ ...kit, productType: "成品" })).toEqual([]);
    expect(kitFitScopes({ ...kit, brand: "万代" })).toEqual([]);
    expect(scopeTargets(doll)).toEqual([doll, megami]);
    expect(scopeTargets(megami)).toEqual([megami]);
    expect(scopeTargets("通用")).toEqual([]);
    const part = { kitIds: ["old"], fitScopes: [doll] };
    expect(fitsKit(part, kit)).toBe(true);
    expect(fitsKit(part, { ...kit, name: "女神装置 朱罗" })).toBe(false);
    expect(fitsKit(part, { ...kit, id: "old", name: "指定机体" })).toBe(true);
    expect(fitsKit({ kitIds: [], fitScopes: [megami] }, { ...kit, name: "女神装置 新款" })).toBe(true);
    expect(fitSummary(part, new Map([[kit.id, kit]]), new Set([kit.id]))).toContain("展柜适配");
  });
  it("样式只匹配明确规格，支持检索和返回同一范围", () => {
    expect(kitFitScopes({ ...kit, name: "女神装置 B1R-M" })).toEqual([megami, megami + " · B1R-M"]);
    expect(matchesScope(doll, "Megami Device BusterDoll")).toBe(true);
    expect(kitUrl(doll)).toBe("/mod-parts?scope=" + encodeURIComponent(doll));
  });
  it("单款和多选字段按并集过滤，旧版或非法范围不能放宽为全部", () => {
    expect(buildPartsFilter({ partIds: ["one"], fitScopes: [megami] })).toBe(
      'status="published" && (id="one" || fitScopes:each?="寿屋 · 女神装置")');
    expect(buildPartsFilter({ fitScopes: ["通用"] })).toContain('id=""');
    expect(buildPartsFilter({ fitScopes: [megami], legacy: true })).toContain('id=""');
    expect(buildPartsFilter({ keyword: "BusterDoll" })).toContain('fitScopes:each?="寿屋 · 女神装置 · BUSTER DOLL"');
  });
  it("外部商品只用逐款确认的范围，通用素体和玉藻前专用件不能混进全系", () => {
    const all = filterMarket("", [], megami);
    expect(all).toHaveLength(3);
    expect(all.every(p => !p.studioBody)).toBe(true);
    const items = filterMarket("", [], kit);
    expect(items).toHaveLength(4);
    expect(items.some(p => p.id === "10240411821525")).toBe(true);
    expect(filterMarket("", [], doll)).toEqual(items);
    expect(filterMarket("", ["汽车"], doll)).toEqual([]);
  });
});
