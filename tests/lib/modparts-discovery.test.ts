/**
 * 指南 03 快照解析契约：返回保持的快照是不可信输入，
 * 值域外的类型/品类整份丢弃，坏行逐条过滤，数值缺省不崩。
 *
 * Batch 02A 复审（2026-12-08）修正了两处语义：
 *  1) **v1 快照必须迁移为 latest**——Batch 01 当时就是按 `-created,id` 排的，
 *     归一成 comprehensive 会让 UI 显示"综合"却继续用 latest 序的分页缓存；
 *  2) v2 的 `sort` 非法 → **整份作废**，未知排序的分页缓存不能复用。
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
  category: "机娘",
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

describe("parseDiscoverySnapshot（v2）", () => {
  it("合法快照原样返回（含已加载页、排序、总页数与滚动位）", () => {
    const parsed = parseDiscoverySnapshot(JSON.stringify(valid));
    expect(parsed?.kind).toBe("model");
    expect(parsed?.sort).toBe("hot");
    expect(parsed?.items).toHaveLength(1);
    expect(parsed?.page).toBe(2);
    expect(parsed?.totalPages).toBe(3);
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

  it("sort 缺键或非法 → 整份作废（不能拿未知排序的分页缓存继续翻页）", () => {
    for (const bad of [undefined, "", "popular", 42, null, "-created,id;DROP TABLE mod_parts"]) {
      const parsed = parseDiscoverySnapshot(JSON.stringify({ ...valid, sort: bad }));
      expect(parsed, String(bad)).toBeNull();
    }
  });

  it("三个合法排序值都能原样读回", () => {
    for (const sort of ["comprehensive", "latest", "hot"] as const) {
      expect(parseDiscoverySnapshot(JSON.stringify({ ...valid, sort }))?.sort).toBe(sort);
    }
  });

  it("缺少 totalPages 时按每页条数推算安全下界，不丢整份快照", () => {
    const { totalPages: _omit, ...rest } = valid;
    const parsed = parseDiscoverySnapshot(JSON.stringify(rest));
    // max(1, page=2, ceil(12/24)=1) = 2：下界不会小于已加载页
    expect(parsed?.totalPages).toBe(2);
    expect(parsed?.page).toBe(2);
    // 已加载 1 页、总数 12 → 1 页
    expect(parseDiscoverySnapshot(JSON.stringify({ ...rest, page: 1 }))?.totalPages).toBe(1);
    // 已加载 1 页、总数 48 → 2 页
    expect(parseDiscoverySnapshot(JSON.stringify({ ...rest, page: 1, total: 48 }))?.totalPages).toBe(2);
  });
});

describe("parseDiscoverySnapshot（v1 → latest 迁移）", () => {
  it("v1 快照没有 sort：迁移为 latest，且保留已加载页与滚动位", () => {
    const { sort: _omit, totalPages: _omitPages, ...v1 } = valid;
    const parsed = parseDiscoverySnapshot(
      JSON.stringify({ ...v1, items: valid.items, page: 2, total: 48, scroll: 480 }),
      { legacy: true }
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.sort).toBe(LEGACY_SNAPSHOT_SORT);
    expect(parsed?.sort).toBe("latest");
    expect(parsed?.page).toBe(2);
    expect(parsed?.scroll).toBe(480);
    expect(parsed?.items).toHaveLength(1);
    // v1 没有 totalPages：按 total / PER_PAGE 推算（48/24 = 2，且不小于已加载页）
    expect(parsed?.totalPages).toBe(2);
  });

  it("v1 里就算混进了 sort 字段也不认：v1 的语言只有 latest", () => {
    const { totalPages: _omitPages, ...v1 } = valid;
    const parsed = parseDiscoverySnapshot(JSON.stringify({ ...v1, sort: "comprehensive" }), { legacy: true });
    expect(parsed?.sort).toBe("latest");
  });

  it("v1 的值域校验与 v2 一致（类型/品类/数值坏了整份丢弃）", () => {
    const { sort: _omit, totalPages: _omitPages, ...v1 } = valid;
    expect(parseDiscoverySnapshot(JSON.stringify({ ...v1, kind: "video" }), { legacy: true })).toBeNull();
    expect(parseDiscoverySnapshot(JSON.stringify({ ...v1, category: "不存在" }), { legacy: true })).toBeNull();
    expect(parseDiscoverySnapshot("not-json", { legacy: true })).toBeNull();
  });

  it("新访客（没有任何快照）仍以 comprehensive 为默认", () => {
    expect(DISCOVERY_DEFAULT_SORT).toBe("comprehensive");
    expect(parseDiscoverySnapshot(null)).toBeNull();
    expect(parseDiscoverySnapshot(null, { legacy: true })).toBeNull();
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
