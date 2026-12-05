/**
 * 指南 04 设计师索引的纯函数契约：
 * 三种排序（推荐/最新/作品数）、代表作去重取前三、关键词匹配。
 */
import { describe, expect, it } from "vitest";
import { matchDesignerKeyword, pickRepresentative, sortDesigners } from "../../src/lib/api/modparts/catalog";

const designer = (over: { id: string; name: string; worksCount: number; official?: boolean; lastWorkAt?: string }) => ({
  handle: over.id,
  ...over,
});

describe("sortDesigners", () => {
  const list = [
    designer({ id: "a", name: "阿尔法", worksCount: 5, official: false, lastWorkAt: "2026-12-01" }),
    designer({ id: "b", name: "白昼工作室", worksCount: 3, official: true, lastWorkAt: "2026-10-01" }),
    designer({ id: "c", name: "星轨造物", worksCount: 9, official: false, lastWorkAt: "2026-11-01" }),
  ];

  it("推荐：官方认证优先，其次作品数", () => {
    expect(sortDesigners(list, "recommend").map((d) => d.id)).toEqual(["b", "c", "a"]);
  });

  it("最新：按最近作品时间降序", () => {
    expect(sortDesigners(list, "latest").map((d) => d.id)).toEqual(["a", "c", "b"]);
  });

  it("作品数：按公开作品数降序，同名次按名称稳定", () => {
    expect(sortDesigners(list, "works").map((d) => d.id)).toEqual(["c", "a", "b"]);
  });

  it("不改原数组（纯函数）", () => {
    const snapshot = list.map((d) => d.id);
    sortDesigners(list, "works");
    expect(list.map((d) => d.id)).toEqual(snapshot);
  });
});

describe("pickRepresentative", () => {
  it("按 id 去重并截断到 3 件", () => {
    const works = [{ id: "p1" }, { id: "p1" }, { id: "p2" }, { id: "p3" }, { id: "p4" }];
    expect(pickRepresentative(works).map((w) => w.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("空输入 / 坏数据返回空数组", () => {
    expect(pickRepresentative([])).toEqual([]);
    expect(pickRepresentative([{ id: "" }])).toEqual([]);
  });
});

describe("matchDesignerKeyword", () => {
  const d = { name: "白昼工作室", handle: "baizhou" };
  it("昵称或乐模号命中；空词恒真", () => {
    expect(matchDesignerKeyword(d, "白昼")).toBe(true);
    expect(matchDesignerKeyword(d, "BAIZHOU")).toBe(true);
    expect(matchDesignerKeyword(d, "月见")).toBe(false);
    expect(matchDesignerKeyword(d, "  ")).toBe(true);
  });
});
