/**
 * 指南 03 快照解析契约：返回保持的快照是不可信输入，
 * 值域外的类型/品类整份丢弃，坏行逐条过滤，数值缺省不崩。
 */
import { describe, expect, it } from "vitest";
import { aggregateDesignerCounts } from "../../src/lib/api/modparts/catalog";
import {
  DISCOVERY_CATEGORIES,
  parseDiscoverySnapshot,
  type DiscoverySnapshot,
} from "../../src/features/modparts/useModPartDiscovery";

const valid: DiscoverySnapshot = {
  kind: "model",
  category: "机娘",
  keyword: "头雕",
  items: [
    { id: "mp1", title: "头雕", effectPhotos: [], authorId: "u1", license: "online", kitIds: [] },
  ],
  total: 12,
  page: 2,
  scroll: 480,
};

describe("parseDiscoverySnapshot", () => {
  it("合法快照原样返回（含已加载页与滚动位）", () => {
    const parsed = parseDiscoverySnapshot(JSON.stringify(valid));
    expect(parsed?.kind).toBe("model");
    expect(parsed?.items).toHaveLength(1);
    expect(parsed?.page).toBe(2);
    expect(parsed?.scroll).toBe(480);
  });

  it("空串 / 坏 JSON / 值域外类型或品类 → 整份丢弃", () => {
    expect(parseDiscoverySnapshot(null)).toBeNull();
    expect(parseDiscoverySnapshot("not-json")).toBeNull();
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, kind: "video" }))).toBeNull();
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, category: "不存在" }))).toBeNull();
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, total: "12" }))).toBeNull();
  });

  it("坏行逐条过滤（缺 id/title/effectPhotos 的条目丢掉）", () => {
    const raw = JSON.stringify({
      ...valid,
      items: [valid.items[0], { id: "mp2" }, { id: "mp3", title: "坏图", effectPhotos: "x" }, null],
    });
    const parsed = parseDiscoverySnapshot(raw);
    expect(parsed?.items.map((p) => p.id)).toEqual(["mp1"]);
  });

  it("品类清空（空串）是合法快照，不会被当成非法值", () => {
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, category: "" }))?.category).toBe("");
    expect(DISCOVERY_CATEGORIES[0].key).toBe("");
  });

  it("设计师 tab 也是合法返回态（kind=designers）", () => {
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, kind: "designers", items: [] }))?.kind).toBe("designers");
  });
});

describe("aggregateDesignerCounts", () => {
  it("按作者聚合公开作品数，缺 authorId 的行忽略", () => {
    const counts = aggregateDesignerCounts([
      { authorId: "u1" },
      { authorId: "u1" },
      { authorId: "u2" },
      { authorId: "" },
      {},
    ]);
    expect(counts.get("u1")).toBe(2);
    expect(counts.get("u2")).toBe(1);
    expect(counts.size).toBe(2);
  });

  it("空输入返回空表（设计师 tab 诚实空态）", () => {
    expect(aggregateDesignerCounts([]).size).toBe(0);
  });
});
