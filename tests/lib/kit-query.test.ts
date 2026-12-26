import { expect, it } from "vitest";
import { kitHints, selectKits } from "@/lib/kitDiscovery";
import { kitSearchText } from "@/lib/kitMatching";
import { phoneticIndex } from "@/lib/kitPinyin.server";
import type { Kit } from "@/lib/types";
import { contentGroups } from "@/lib/kitQuery";
import { matchesGroups } from "@/lib/searchTerms";
import notes from "@/lib/kitCatalogNotes.json";

const phonetics = phoneticIndex();
function indexed(kit: Kit) {
  return { kit, text: kitSearchText(kit), phonetic: phonetics(kit) };
}
const kits = [
  "RG 1/144 RX-78-2 Gundam Ver 2.0 (Hatsune Miku Ver.)",
  "MG RX-178 Ver.2.0", "RG RX-78-20 Ver.2.0", "RG RX-78-2 Ver.12.0",
  "RG 1/144 RX-78-2 Gundam Ver 2.0", "MG 1/100 RX-78-2 Gundam Ver 2.0",
  "全能强袭自由高达", "强袭自由高达", "MG 自由高达 Ver.2.0",
].map((name, i) => indexed({ name, id: String(i), brand: "万代" }));
kits.push(indexed({ id: "e", name: "BULLET KNIGHTS EXECUTIONER HELL BLAZE",
  brand: "寿屋", sourceUrl: "https://kotobukiya-us.com/products/190526072145" }));
const search = (q: string) => selectKits(kits, q, true);
const ids = (q: string) => search(q).rows.map(row => row.id);

it("不丢失型号、等级、版本和排除条件，普通款在前", () => {
  for (const q of ["RX782 2.0", "ＲＸ－７８－２ Ver.２.０", "RX 78 2 2.0", "万代元祖二点零", "元祖万代2.0"]) {
    expect(ids(q).sort(), q).toEqual(["0", "4", "5"]);
    expect(ids(q)[0], q).not.toBe("0");
  }
  for (const q of ["元祖RG2.0", "万代RG元祖2.0", "RG78二点零", "元祖2.0RG", "RG 元祖 2.0"]) {
    expect(ids(q), q).toEqual(["4", "0"]);
  }
  expect(ids("元祖RG2.0 普通版")).toEqual(["4"]);
  expect(ids("万代元祖2.0 不要初音").sort()).toEqual(["4", "5"]);
  expect(ids("元祖2.0 初音")).toEqual(["0"]);
  expect(ids("自由高达")[0]).toBe("8");
  expect(ids("强自")[0]).toBe("7");
  expect(ids("RX-178 3.0")).toEqual([]);
  expect(ids("zzzzzqqq999")).toEqual([]);
});

it("全拼、首字母、分词、纠错和可撤回的原词检索", () => {
  for (const q of ["chuxingzhe", "cxz", "处刑者机娘", "寿屋女神装置处刑者", "K社处刑人"]) {
    expect(ids(q), q).toEqual(["e"]);
  }
  expect(ids("yuanzu")).toContain("4");
  expect(ids("qiangzi")).toContain("7");
  expect(search("处形者")).toMatchObject({ correction: "处刑者", kind: "similar" });
  expect(selectKits(kits, "处形者", false).rows).toEqual([]);
  expect(ids("万带元主2.0")).toContain("4");
  const hints = kitHints(search("元祖2.0"), "元祖2.0");
  expect(hints.filters).toEqual(expect.arrayContaining(["RG", "MG"]));
  expect(hints.related).toContain("RX-78-2");
});

it("简介明确写出的武器同义词排在附加检索线索之前", () => {
  const pool = Array.from({length: 4}, (_, i) => {
    const kit = { id: String(i), name: "测试机型" + i };
    return { kit, text: kitSearchText(kit, ["巨剑"]) };
  });
  pool.push(indexed({ id: "hero", name: "图库测试机甲", intro: "配备重剑的机娘，成熟气质" }));
  expect(selectKits(pool, "大剑", true).rows[0].id).toBe("hero");
});

it("改件和笔记的型号、简称和厂商跨字段命中", () => {
  expect(matchesGroups(contentGroups("万代元祖2.0水贴"), ["Bandai", "RX-78-2 Ver.2.0", "水贴"])).toBe(true);
  expect(matchesGroups(contentGroups("寿屋处刑者"), ["Kotobukiya", "子弹骑士 处刑人"])).toBe(true);
  expect(matchesGroups(contentGroups("RX782"), ["RX-178"])).toBe(false);
});

// 固定抽取档案原有编号，不采集用户搜索记录。每个查询都在完整候选池上执行。
it("500 个独立商品编号在全量档案中精确召回", () => {
  const pool = Object.entries(notes).map(([id, entry]) => indexed({ id, name: entry.name, brand: entry.brand }));
  const labels = new Map<string, string | null>();
  for (const { kit } of pool) {
    const code = kit.name.match(/\b[A-Za-z]{1,5}-?[A-Z]?\d{2,}[A-Za-z]?\b/)?.[0].toLowerCase();
    if (code) labels.set(code, labels.has(code) ? null : kit.id);
  }
  const sample = [...labels].filter(([, id]) => id).slice(0, 500);
  expect(sample).toHaveLength(500);
  let first = 0, five = 0;
  for (const [code, id] of sample) {
    const hits = selectKits(pool, code, true).rows;
    if (hits[0]?.id === id) first++;
    if (hits.slice(0, 5).some(kit => kit.id === id)) five++;
  }
  console.info("商品编号抽样", { first, five, total: sample.length });
  expect(first).toBeGreaterThanOrEqual(475);
  expect(five).toBeGreaterThanOrEqual(490);
}, 30000);

it("长标题保留原有字距，成对短横线是名称的一部分，单侧短横线仍排除", () => {
  const name = "MG 1/100 高达F91 Ver.2.0 背部加农炮装备型与双VSBR装备型";
  const aliases = "MG 1/100 ガンダムF91 Ver.2.0 バックキャノン装着型 & ツイン・ヴェスバー装着型";
  const other = "HG ガンダムベース限定 TOLRO-800 -トロハチ-";
  const pool = [indexed({id:"a",name,aliases}),indexed({id:"b",name:"HG 高达基地限定 TOLRO-800 托罗八",aliases:other})];
  for (const q of [name, aliases, other, "-トロハチ-"]) {
    expect(selectKits(pool,q,true).rows[0]?.id,q).toBe([name,aliases].includes(q)?"a":"b");
  }
  expect(selectKits(pool,"TOLRO-800 -托罗八",true).rows).toEqual([]);
});

it("全名中的多词副标题和分隔符不会排除自身，中文主体与原文均能命中", () => {
  const name = "Tsubasa Ibuki -The Animation-";
  const pool = [indexed({ id: "a", name }), indexed({ id: "b", name: "1:6 Satoru Gojo Action Figure" })];
  for (const keyword of [name, "伊吹翼 动画版", "伊吹翼 动画版 · " + name]) {
    expect(selectKits(pool, keyword, false).rows[0]?.id).toBe("a");
  }
  for (const keyword of ["五条悟", "1:6 Satoru Gojo Action Figure"]) {
    expect(selectKits(pool, keyword, false).rows[0]?.id).toBe("b");
  }
  expect(selectKits(pool, "Tsubasa -Animation", false).rows).toEqual([]);
});
