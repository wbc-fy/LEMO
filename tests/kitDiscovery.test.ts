import { expect, it } from "vitest";
import { selectKits, orderLibrary, type Taste } from "@/lib/kitDiscovery";
import { kitSearchText } from "@/lib/kitMatching";
import { dailyLowest, dayStart } from "@/lib/kitPrices";
import { emptyWatch } from "@/lib/kitWatch";

const pool = ["自由高达", "女神装置", "机娘"].map((name, i) => {
  const kit = { id: String(i), name, brand: "厂" + i };
  return { kit, text: kitSearchText(kit, i === 1 ? ["御姐", "白发"] : []) };
});

it("精确匹配优先，缺一项按已命中标签排序，错字用相邻字，完全陌生的词另标推荐", () => {
  expect(selectKits(pool, "御姐机娘", true)).toEqual({ rows: [pool[1].kit], kind: "exact" });
  const near = selectKits(pool, "御姐机娘猫耳", true);
  expect(near.kind).toBe("similar");
  expect(near.rows[0].name).toBe("女神装置");
  expect(selectKits(pool, "自游高达", true).rows[0].name).toBe("自由高达");
  expect(selectKits(pool, "毫无交集", true)).toMatchObject({ kind: "suggested", rows: pool.map(p=>p.kit) });
  expect(selectKits(pool, "6976038440290", true).rows).toEqual([]);
  expect(selectKits(pool, "御姐机娘猫耳", false).rows).toEqual([]);
});

const taste: Taste = { seed: 42, owned: new Set(), watch: emptyWatch };
const kits = Array.from({length: 120}, (_,i) => ({id: "k"+i, brand: i%2 ? "甲" : "乙"}));
it("相同种子翻页不变，新浏览顺序不同，追踪和想买在全库排序中生效", () => {
  const order = orderLibrary(kits, "", taste);
  expect(orderLibrary(kits, "", taste)).toEqual(order);
  expect(orderLibrary(kits, "", {...taste, seed: 43}).slice(0,30)).not.toEqual(order.slice(0,30));
  expect(new Set(order.map(k=>k.id)).size).toBe(120);
  const first = orderLibrary(kits, "", { ...taste, watch: { ...emptyWatch,
    brands: [{name:"甲", seen:[]}], wishes:[{id:"k99",name:"想买",remind:false,since:""}] } }).slice(0,30);
  expect(first.every(kit => kit.brand === "甲")).toBe(true);
  expect(first.some(kit => kit.id === "k99")).toBe(true);
  const similar = orderLibrary(kits, "", { ...taste, owned: new Set(["k0","k2"]) }).slice(0,30);
  expect(similar.filter(kit => kit.brand === "乙").length).toBeGreaterThan(20);
});

it("价格和日期均在分页前排序，忽略无效值，同价顺序稳定", () => {
  const rows = [...kits, {id:"x",releaseDate:"2026-01-01"}, {id:"y",releaseDate:"2025-01-01"},
    {id:"z",releaseDate:"2026-02-30"}];
  const prices = {x:200, y:100, z:100};
  expect(orderLibrary(rows, "low", taste, prices).slice(0,3).map(k=>k.id)).toEqual(["y","z","x"]);
  expect(orderLibrary(rows, "high", taste, prices).slice(0,3).map(k=>k.id)).toEqual(["x","y","z"]);
  expect(orderLibrary(rows, "old", taste).slice(0,2).map(k=>k.id)).toEqual(["y","x"]);
  expect(orderLibrary(rows, "new", taste).slice(0,2).map(k=>k.id)).toEqual(["x","y"]);
});

it("仅按同款今日各平台最低分排序，不沿用昨天或未来报价", () => {
  const hour = dayStart(1000);
  const item = {kit:"k", hour, jd:500, taobao:600, pinduoduo:0};
  expect(dailyLowest([item, {...item, hour:hour-1, jd:1}, {...item, hour:hour+1, taobao:300},
    {...item, hour:hour+8, jd:2}],hour+2)).toEqual({k:{cents:300,market:"taobao"}});
});

it("上轮首批即使偏好最高也后置，小目录保留全部款，显式排序不受影响", () => {
  const first = orderLibrary(kits, "", taste).slice(0,30);
  const previous = new Set(first.map(k => k.id));
  const next = { ...taste, previous };
  const ordered = orderLibrary(kits, "", next);
  expect(ordered.slice(-30)).toEqual(first);
  expect(new Set(ordered).size).toBe(kits.length);
  const small = [...first, ordered[0]];
  expect(orderLibrary(small, "", next)).toEqual([ordered[0], ...first]);
  const prices = { [first[0].id]: 1 };
  expect(orderLibrary(small, "low", next, prices)[0]).toBe(first[0]);
});
