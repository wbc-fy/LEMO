/**
 * 指南 03 快照解析契约：返回保持的快照是不可信输入，
 * 值域外的类型/品类整份丢弃，坏行逐条过滤，数值缺省不崩。
 *
 * Batch 02B（多品类）语义：
 *  - v3：`categories` 必须是数组；数组里的未知值只丢弃，不连坐丢整份；
 *  - v2（Batch 02A）：单品类 `category` 迁移为数组，sort 必须合法；
 *  - v1（Batch 01）：sort 恒迁移为 latest，单品类同样迁移为数组。
 *  品类是查询条件，迁移错 = 拿别的一组结果继续翻页，所以三种版本都要单独锁。
 */
import { describe, expect, it } from "vitest";
import { aggregateDesignerCounts } from "../../src/lib/api/modparts/catalog";
import {
  DISCOVERY_CATEGORIES,
  DISCOVERY_DEFAULT_SORT,
  LEGACY_SNAPSHOT_SORT,
  parseDiscoverySnapshot,
  type DiscoverySnapshot,
} from "../../src/features/modparts/useModPartDiscovery";

const valid: DiscoverySnapshot = {
  kind: "model",
  categories: ["机娘"],
  keyword: "头雕",
  sort: "hot",
  items: [
    { id: "mp1", title: "头雕", effectPhotos: [], authorId: "u1", license: "online", kitIds: [] },
  ],
  total: 12,
  page: 2,
  totalPages: 3,
  scroll: 480,
};

describe("parseDiscoverySnapshot（v3 多品类）", () => {
  it("合法快照原样返回（含品类数组、排序、总页数与滚动位）", () => {
    const parsed = parseDiscoverySnapshot(JSON.stringify(valid));
    expect(parsed?.kind).toBe("model");
    expect(parsed?.categories).toEqual(["机娘"]);
    expect(parsed?.sort).toBe("hot");
    expect(parsed?.items).toHaveLength(1);
    expect(parsed?.page).toBe(2);
    expect(parsed?.totalPages).toBe(3);
    expect(parsed?.scroll).toBe(480);
  });

  it("多品类去重 + 码点排序规范化（点选顺序不同 = 同一组条件）", () => {
    const a = parseDiscoverySnapshot(JSON.stringify({ ...valid, categories: ["原创", "机娘", "机娘"] }));
    const b = parseDiscoverySnapshot(JSON.stringify({ ...valid, categories: ["机娘", "原创"] }));
    expect(a?.categories).toEqual(["原创", "机娘"]);
    expect(b?.categories).toEqual(a?.categories);
  });

  it("未知/脏品类值只丢弃，不连坐丢整份（滚动位与已加载页保留）", () => {
    const parsed = parseDiscoverySnapshot(
      JSON.stringify({ ...valid, categories: ["机娘", "不存在", "", 42, null] })
    );
    expect(parsed?.categories).toEqual(["机娘"]);
    expect(parsed?.scroll).toBe(480);
    expect(parsed?.page).toBe(2);
    // 全部是脏值 → 等于"全部品类"，仍是合法快照
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, categories: ["不存在"] }))?.categories).toEqual([]);
  });

  it("categories 非数组 / 缺键 → 整份作废（不能用未知条件的分页缓存翻页）", () => {
    for (const bad of [undefined, "机娘", 42, null, {}]) {
      expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, categories: bad })), String(bad)).toBeNull();
    }
  });

  it("sort 缺键或非法 → 整份作废", () => {
    for (const bad of [undefined, "", "popular", 42, null, "-created,id;DROP TABLE mod_parts"]) {
      expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, sort: bad })), String(bad)).toBeNull();
    }
  });

  it("三个合法排序值都能原样读回", () => {
    for (const sort of ["comprehensive", "latest", "hot"] as const) {
      expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, sort }))?.sort).toBe(sort);
    }
  });

  it("基础字段坏值 / 值域外类型或品类 → 整份丢弃", () => {
    expect(parseDiscoverySnapshot(null)).toBeNull();
    expect(parseDiscoverySnapshot("not-json")).toBeNull();
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, kind: "video" }))).toBeNull();
    /* v3 只认 categories 数组：旧字段 category 即使存在也不参与（不会被误读成条件） */
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, category: "不存在" }))?.categories).toEqual(["机娘"]);
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, total: "12" }))).toBeNull();
  });

  it("坏行逐条过滤（缺 id/title/effectPhotos 的条目丢掉）", () => {
    const raw = JSON.stringify({
      ...valid,
      items: [valid.items[0], { id: "mp2" }, { id: "mp3", title: "坏图", effectPhotos: "x" }, null],
    });
    expect(parseDiscoverySnapshot(raw)?.items.map((p) => p.id)).toEqual(["mp1"]);
  });

  it("设计师 tab 也是合法返回态（kind=designers）", () => {
    expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, kind: "designers", items: [] }))?.kind).toBe("designers");
  });

  it("缺少 totalPages 时按每页条数推算安全下界，不丢整份快照", () => {
    const { totalPages: _omit, ...rest } = valid;
    // max(1, page=2, ceil(12/24)=1) = 2：下界不会小于已加载页
    expect(parseDiscoverySnapshot(JSON.stringify(rest))?.totalPages).toBe(2);
    expect(parseDiscoverySnapshot(JSON.stringify({ ...rest, page: 1 }))?.totalPages).toBe(1);
    expect(parseDiscoverySnapshot(JSON.stringify({ ...rest, page: 1, total: 48 }))?.totalPages).toBe(2);
  });
});

describe("parseDiscoverySnapshot（v2 → 多品类迁移）", () => {
  const v2 = {
    kind: "model",
    category: "机娘",
    keyword: "头雕",
    sort: "hot",
    items: valid.items,
    total: 12,
    page: 2,
    totalPages: 3,
    scroll: 480,
  };

  it("单品类迁移为数组，sort 原样保留", () => {
    const parsed = parseDiscoverySnapshot(JSON.stringify(v2), { version: 2 });
    expect(parsed?.categories).toEqual(["机娘"]);
    expect(parsed?.sort).toBe("hot");
    expect(parsed?.page).toBe(2);
    expect(parsed?.scroll).toBe(480);
  });

  it("空品类（全部）迁移为空数组", () => {
    expect(parseDiscoverySnapshot(JSON.stringify({ ...v2, category: "" }), { version: 2 })?.categories).toEqual([]);
  });

  it("v2 的 sort 非法或缺失 → 整份作废（沿用 02A 口径）", () => {
    expect(parseDiscoverySnapshot(JSON.stringify({ ...v2, sort: "popular" }), { version: 2 })).toBeNull();
    const { sort: _omit, ...noSort } = v2;
    expect(parseDiscoverySnapshot(JSON.stringify(noSort), { version: 2 })).toBeNull();
  });

  it("v2 品类值域外 / 缺键 → 整份作废", () => {
    expect(parseDiscoverySnapshot(JSON.stringify({ ...v2, category: "不存在" }), { version: 2 })).toBeNull();
    const { category: _omit, ...noCat } = v2;
    expect(parseDiscoverySnapshot(JSON.stringify(noCat), { version: 2 })).toBeNull();
  });
});

describe("parseDiscoverySnapshot（v1 → latest + 多品类迁移）", () => {
  const v1 = {
    kind: "all",
    category: "原创",
    keyword: "",
    items: valid.items,
    total: 24,
    page: 1,
    scroll: 0,
  };

  it("v1 没有 sort：迁移为 latest；单品类迁移为数组", () => {
    const parsed = parseDiscoverySnapshot(JSON.stringify(v1), { version: 1 });
    expect(parsed?.sort).toBe(LEGACY_SNAPSHOT_SORT);
    expect(parsed?.sort).toBe("latest");
    expect(parsed?.categories).toEqual(["原创"]);
    expect(parsed?.page).toBe(1);
  });

  it("v1 空品类 → 空数组；值域外品类整份丢弃", () => {
    expect(parseDiscoverySnapshot(JSON.stringify({ ...v1, category: "" }), { version: 1 })?.categories).toEqual([]);
    expect(parseDiscoverySnapshot(JSON.stringify({ ...v1, category: "不存在" }), { version: 1 })).toBeNull();
  });

  it("新访客（没有任何快照）仍以 comprehensive 为默认", () => {
    expect(DISCOVERY_DEFAULT_SORT).toBe("comprehensive");
    expect(parseDiscoverySnapshot(null)).toBeNull();
    expect(parseDiscoverySnapshot(null, { version: 2 })).toBeNull();
    expect(parseDiscoverySnapshot(null, { version: 1 })).toBeNull();
  });

  it("品类清单仍以配置为准（抽屉与胶囊共用）", () => {
    expect(DISCOVERY_CATEGORIES[0].key).toBe("");
    expect(DISCOVERY_CATEGORIES.map((c) => c.key)).toContain("机娘");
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
