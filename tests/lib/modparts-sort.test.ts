/**
 * Batch 02A 排序契约（纯函数层，e2e 另有服务端排序与分页用例）
 *
 * 三条铁律在这里锁死：
 *  1) 调用的 sort 字符串只能来自白名单 —— 外部传什么都不会拼进查询；
 *  2) 三条规则末位恒为 `id` 决胜 —— 跨页不重不漏的前提；
 *  3) mock/离线的比较器与 SQL ORDER BY 同序（否则离线演示与真实站点顺序分叉）。
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODPART_SORT,
  MODPART_SORT_EXPR,
  compareModPartRows,
  isModPartSort,
  modPartSortExpr,
  resolveModPartSort,
  sortModPartRows,
} from "../../src/lib/api/modparts/catalog";

interface Row {
  id: string;
  likeCount?: number;
  favoriteCount?: number;
  created?: string;
}

const A: Row = { id: "aaa", likeCount: 5, favoriteCount: 0, created: "2026-12-01 10:00:00.000Z" };
const B: Row = { id: "bbb", likeCount: 9, favoriteCount: 1, created: "2026-12-02 10:00:00.000Z" };
const C: Row = { id: "ccc", likeCount: 2, favoriteCount: 4, created: "2026-12-03 10:00:00.000Z" };
const D: Row = { id: "ddd", likeCount: 9, favoriteCount: 1, created: "2026-11-30 10:00:00.000Z" };

const ids = (rows: Row[]) => rows.map((r) => r.id);

describe("排序白名单", () => {
  it("三条表达式固定且都以 id 决胜（跨页稳定的前提）", () => {
    expect(MODPART_SORT_EXPR).toEqual({
      comprehensive: "-favoriteCount,-likeCount,-created,id",
      latest: "-created,id",
      hot: "-likeCount,-favoriteCount,-created,id",
    });
    for (const expr of Object.values(MODPART_SORT_EXPR)) {
      expect(expr.endsWith(",id")).toBe(true);
    }
    expect(new Set(Object.values(MODPART_SORT_EXPR)).size).toBe(3);
  });

  it("默认排序是最新（既有调用方行为不变）", () => {
    expect(DEFAULT_MODPART_SORT).toBe("latest");
    expect(modPartSortExpr(undefined)).toBe(MODPART_SORT_EXPR.latest);
  });

  it("任意外部字符串/注入串都只能落回默认表达式", () => {
    const dirty = [
      "",
      "popular",
      "-created",
      "likeCount",
      "-created,id; DROP TABLE mod_parts",
      "-likeCount) OR 1=1 --",
      null,
      undefined,
      0,
      {},
    ];
    for (const value of dirty) {
      expect(modPartSortExpr(value), String(value)).toBe(MODPART_SORT_EXPR.latest);
      expect(resolveModPartSort(value)).toBe(DEFAULT_MODPART_SORT);
      expect(isModPartSort(value)).toBe(false);
    }
  });

  it("三个合法值原样解析", () => {
    for (const sort of ["comprehensive", "latest", "hot"] as const) {
      expect(resolveModPartSort(sort)).toBe(sort);
      expect(modPartSortExpr(sort)).toBe(MODPART_SORT_EXPR[sort]);
      expect(isModPartSort(sort)).toBe(true);
    }
  });
});

describe("比较器与 SQL ORDER BY 同序", () => {
  it("综合：收藏 > 点赞 > 发布时间 > id", () => {
    const rows = [A, B, C, D];
    expect(ids(sortModPartRows(rows, "comprehensive"))).toEqual(["ccc", "bbb", "ddd", "aaa"]);
  });

  it("热门：点赞 > 收藏 > 发布时间 > id", () => {
    const rows = [A, B, C, D];
    expect(ids(sortModPartRows(rows, "hot"))).toEqual(["bbb", "ddd", "aaa", "ccc"]);
  });

  it("最新：发布时间倒序，同时间按 id 升序", () => {
    const rows = [A, B, C, D];
    expect(ids(sortModPartRows(rows, "latest"))).toEqual(["ccc", "bbb", "aaa", "ddd"]);
    const sameSecond = [
      { id: "zzz", created: "2026-12-01 10:00:00.000Z" },
      { id: "aaa", created: "2026-12-01 10:00:00.000Z" },
    ];
    expect(ids(sortModPartRows(sameSecond, "latest"))).toEqual(["aaa", "zzz"]);
  });

  it("缺列按 0/空串参与排序，不抛错", () => {
    const rows: Row[] = [{ id: "b" }, { id: "a", likeCount: 3 }];
    expect(ids(sortModPartRows(rows, "hot"))).toEqual(["a", "b"]);
    expect(ids(sortModPartRows(rows, "latest"))).toEqual(["a", "b"]);
  });

  it("结果与输入顺序无关（同一组行的排序是确定的）", () => {
    const forward = ids(sortModPartRows([A, B, C, D], "hot"));
    const backward = ids(sortModPartRows([D, C, B, A], "hot"));
    expect(backward).toEqual(forward);
  });

  it("不改入参数组", () => {
    const rows = [A, B, C, D];
    const snapshot = ids(rows);
    sortModPartRows(rows, "comprehensive");
    expect(ids(rows)).toEqual(snapshot);
  });

  it("比较器是反对称的（a<b 时 b>a）", () => {
    for (const sort of ["comprehensive", "latest", "hot"] as const) {
      for (const [x, y] of [[A, B], [B, C], [C, D], [A, D]] as [Row, Row][]) {
        expect(Math.sign(compareModPartRows(x, y, sort))).toBe(-Math.sign(compareModPartRows(y, x, sort)));
      }
    }
  });
});
