/**
 * 运营后台台账（指南 35）纯函数契约：
 * 指标格式（未知 ≠ 0）、警示判定、指标去向、入口表完备性。
 */
import { describe, expect, it } from "vitest";
import {
  METRIC_CARDS,
  ENTRIES,
  formatMetric,
  isMetricAlert,
  panelTitle,
} from "../../src/features/admin/adminHomeModel";

describe("指标格式", () => {
  it("未知值显示「—」，0 就是 0（不拿 0 冒充未知）", () => {
    expect(formatMetric(undefined)).toBe("—");
    expect(formatMetric(null)).toBe("—");
    expect(formatMetric(Number.NaN)).toBe("—");
    expect(formatMetric(0)).toBe("0");
    expect(formatMetric(3)).toBe("3");
    expect(formatMetric(1234)).toBe("1,234");
  });

  it("负数与小数为脏数据：夹到 0 并取整", () => {
    expect(formatMetric(-5)).toBe("0");
    expect(formatMetric(3.7)).toBe("3");
  });
});

describe("警示判定", () => {
  const pending = METRIC_CARDS.find((c) => c.key === "pending")!;
  const done = METRIC_CARDS.find((c) => c.key === "doneToday")!;

  it("只有「待」类指标且 >0 才高亮", () => {
    expect(isMetricAlert(pending, 3)).toBe(true);
    expect(isMetricAlert(pending, 0)).toBe(false);
    expect(isMetricAlert(pending, undefined)).toBe(false);
  });

  it("「今日完成」永不高亮（完成不是告警）", () => {
    expect(isMetricAlert(done, 12)).toBe(false);
  });
});

describe("台账入口", () => {
  it("每个指标直达对应队列，已完成与待处理分开", () => {
    expect(METRIC_CARDS.map(({ key, tab }) => [key, tab])).toEqual([
      ["pending", "reports"], ["tickets", "tickets"], ["verify", "orgs"], ["doneToday", "resolved"],
    ]);
  });

  it("入口不重复，保留原有面板、模型标签链接和独立的申请队列", () => {
    const tabs = ENTRIES.map(e => e.tab);
    expect(new Set(tabs).size).toBe(tabs.length);
    expect(tabs.sort()).toEqual([
      "reports", "patrol", "users", "announcements", "words", "overview", "jobs", "shops", "orgs",
      "ops", "automation", "recycle", "content", "tags", "privacy", "guardian", "tickets",
    ].sort());
    expect(ENTRIES.find(e => e.tab === "tags")).toMatchObject({ href: "/admin/kit-tags" });
  });

  it("panelTitle 反查中文名，未知回落「管理」", () => {
    expect(panelTitle("reports")).toBe("举报审核");
    expect(panelTitle("recycle")).toBe("稿件处置");
    expect(panelTitle("nope")).toBe("管理");
  });

  it("缺少数据的指标不触发告警，零值仍正常显示", () => {
    for (const card of METRIC_CARDS) {
      expect(isMetricAlert(card, null)).toBe(false);
      expect(isMetricAlert(card, Number.NaN)).toBe(false);
      expect(isMetricAlert(card, 0)).toBe(false);
    }
  });
});
