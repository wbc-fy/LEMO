import { expect, it } from "vitest";
import { kitInterests, recommendKits } from "@/lib/kitRecommendations";
import { emptyWatch } from "@/lib/kitWatch";

const now = Date.parse("2026-12-26T02:00:00Z");
const base = { now, seed: 42, watch: emptyWatch, owned: new Set<string>() };
const rows = Array.from({ length: 120 }, (_, i) => ({ id: "k" + i, brand: i % 2 ? "甲" : "乙" }));
const fan = { ...base, watch: { ...emptyWatch,
  brands: [{ name: "甲", seen: [] }], wishes: [{ id: "k99", name: "想买", remind: false, since: "" }] } };

it("重新进入打散强偏好厂商，保留想买关联，翻页和小目录不丢款", () => {
  const order = recommendKits(rows, fan);
  expect(order).toEqual(recommendKits(rows, fan));
  const first = order.slice(0, 30);
  const count = first.filter(k => k.brand === "甲").length;
  expect(count).toBeGreaterThan(15);
  expect(count).toBeLessThanOrEqual(24);
  expect(first.some(k => k.id === "k99")).toBe(true);
  const previous = new Set(first.map(k => k.id));
  const second = recommendKits(rows, { ...fan, seed: 43, previous });
  expect(second.slice(0, 30).some(k => previous.has(k.id))).toBe(false);
  expect(new Set(second.map(k => k.id)).size).toBe(120);
  const tiny = [rows[0], rows[0], rows[1]];
  expect(recommendKits(tiny, { ...fan, previous: new Set(["k1"]) })).toEqual(rows.slice(0, 2));
});

it("深度、回访、关联收藏与普通浏览分开计算，近期衰减快于长期", () => {
  const visits = [1, 2, 3].map(n => ({ id: "kit:" + n, keys: ["kit:" + n], at: now,
    level: n === 3 ? 3 as const : n === 2 ? 2 as const : undefined }));
  const data = { ...base, visits: [...visits, { id: "post:a", keys: ["kit:4"], at: now }], favorites: new Set(["a"]) };
  const { recent, lasting } = kitInterests(data);
  expect(recent.get("kit:3")).toBeGreaterThan(recent.get("kit:2")!);
  expect(recent.get("kit:2")).toBeGreaterThan(recent.get("kit:1")!);
  expect(lasting.has("kit:1")).toBe(false);
  expect(lasting.get("kit:4")).toBe(4);
  expect(kitInterests({ ...data, favorites: new Set() }).lasting.has("kit:4")).toBe(false);
  const later = kitInterests({ ...data, now: now + 14 * 86400000 });
  expect(later.recent.get("kit:3")!).toBeLessThan(recent.get("kit:3")! / 3);
  expect(later.lasting.get("kit:3")!).toBeGreaterThan(lasting.get("kit:3")! / 2);
});

it("冷启动有新品和趋势，无偏好或缺数据时仍完整探索，已入柜款后置", () => {
  const catalog = rows.map((r, i) => ({ ...r, releaseDate: i < 10 ? "2026-12-25" : "待定" }));
  const trends = new Set(rows.slice(10, 20).map(k => k.id));
  const cold = recommendKits(catalog, { ...base, trends });
  const collector = recommendKits(catalog, { ...base, trends, owned: new Set(["k0"]) });
  expect(collector.at(-1)?.id).toBe("k0");
  expect(collector.slice(0, 30).filter(k => k.brand === "乙").length).toBeGreaterThan(15);
  expect(cold.slice(0, 30).filter(k => Number(k.id.slice(1)) < 20).length).toBeGreaterThanOrEqual(12);
  expect(cold.slice(0, 30).some(k => trends.has(k.id))).toBe(true);
  expect(recommendKits([], base)).toEqual([]);
  expect(recommendKits(rows, { ...fan, interestWeight: 0 })).toEqual(recommendKits(rows, base));
  const single = rows.map(row => ({ ...row, brand: "同厂", line: "同系列" }));
  expect(recommendKits(single, base)).toHaveLength(rows.length);
});

it("近期兴趣、跨品牌外观和探索都有位置，真实曝光降低多轮重复", () => {
  const looks = new Map(rows.slice(0, 12).map(k => [k.id, 1]));
  const interests = new Map(rows.slice(30, 45).map(k => ["kit:" + k.id, 5]));
  const first = recommendKits(rows, { ...fan, looks, interests }).slice(0, 30);
  expect(first.filter(k => looks.has(k.id)).length).toBeGreaterThanOrEqual(4);
  expect(first.filter(k => interests.has("kit:" + k.id)).length).toBeGreaterThanOrEqual(5);
  const original = recommendKits(rows, base).slice(0, 30);
  const exposure = new Map(original.map(k => [k.id, .9]));
  const next = recommendKits(rows, { ...base, exposure }).slice(0, 30);
  expect(next.filter(k => exposure.has(k.id)).length).toBeLessThan(5);
});

it("过期兴趣不再占用推荐位，打散同厂时优先选未曝光的其他厂商型号", () => {
  const old = { id: "kit:k1", at: now - 365 * 86400000, keys: ["brand:甲", "kit:k1"] };
  expect(recommendKits(rows, { ...base, visits: [old] })).toEqual(recommendKits(rows, base));
  const exposure = new Map(rows.filter(k => k.brand === "乙" && k.id !== "k2").map(k => [k.id, 1.5]));
  const firstOther = recommendKits(rows, { ...fan, exposure }).find(k => k.brand === "乙");
  expect(firstOther?.id).toBe("k2");
});
