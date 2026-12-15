import { expect, it } from "vitest";
import { acknowledge, parseWatch, releaseDays, releaseLabel, today, watchUpdates, type Watch } from "@/lib/kitWatch";

const watch: Watch = {
  wishes: [{ id: "a", name: "甲", since: "2026-12-01", remind: true }],
  brands: [{ name: "国内厂商", seen: ["a"] }], read: [],
};
const kit = { id: "a", name: "甲", brand: "国内厂商", releaseDate: "2026-12-15" };

it("以北京时间跨日，拒绝不完整和无效日期", () => {
  expect(today(Date.parse("2026-12-14T16:00:00Z"))).toBe("2026-12-15");
  for (const date of [undefined, "", "待定", "2026-12", "2026-02-29"]) {
    expect(releaseDays(date, "2026-12-01")).toBeNull();
    expect(releaseLabel(date, "2026-12-01")).toBe("");
  }
});

it("提前七天、发售日分别提示，已读不重复，延期后重新计算", () => {
  expect(watchUpdates(watch,[kit],"2026-12-07").alerts).toHaveLength(0);
  const first = watchUpdates(watch,[kit],"2026-12-08");
  expect(first.alerts[0].days).toBe(7);
  const read = acknowledge(watch, first);
  expect(watchUpdates(read,[kit],"2026-12-14").alerts).toHaveLength(0);
  expect(watchUpdates(read,[kit],"2026-12-15").alerts[0].days).toBe(0);
  expect(watchUpdates(read,[{ ...kit, releaseDate: "2026-12-18" }],"2026-12-14").alerts).toHaveLength(1);
  expect(watchUpdates(read,[kit],"2026-12-19").alerts).toHaveLength(0);
});

it("发售次日立即结束提醒，历史款仅显示已发售", () => {
  expect(releaseLabel(kit.releaseDate,"2026-12-14")).toBe("1 天后发售");
  expect(releaseLabel(kit.releaseDate,"2026-12-15")).toBe("今日发售");
  expect(releaseLabel(kit.releaseDate,"2026-12-16")).toBe("已发售");
  expect(watchUpdates(watch,[kit],"2026-12-16").alerts).toEqual([]);
});

it("不提示旧款、关闭提醒和已经下架的商品", () => {
  expect(watchUpdates(watch,[{ ...kit, releaseDate: "2026-11-30" }],"2026-12-01").alerts).toEqual([]);
  expect(watchUpdates({ ...watch, wishes: [{ ...watch.wishes[0], remind: false }] },[kit],"2026-12-15").alerts).toEqual([]);
  expect(watchUpdates(watch,[],"2026-12-15").alerts).toEqual([]);
});

it("仅提示追踪后新增的同厂商品，已读后更新基线", () => {
  const rows = [kit, { ...kit, id: "b" }, { ...kit, id: "c", brand: "其他" }];
  const updates = watchUpdates(watch, rows, "2026-12-01");
  expect(updates.fresh.map(k => k.id)).toEqual(["b"]);
  expect(watchUpdates(acknowledge(watch,updates),rows,"2026-12-01").fresh).toEqual([]);
  expect(parseWatch("bad").wishes).toEqual([]);
});
