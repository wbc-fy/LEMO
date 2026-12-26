/**
 * 运营后台台账（指南 35）纯函数契约：
 * 指标格式（未知 ≠ 0）、警示判定、待办副标题、入口表完备性。
 */
import { describe, expect, it } from "vitest";
import {
  ADMIN_HOME_NOTE,
  METRIC_CARDS,
  MORE_ENTRIES,
  TODO_ENTRIES,
  formatMetric,
  isMetricAlert,
  panelTitle,
  todoSubtitle,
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

describe("三个指标的定义", () => {
  it("顺序与概念图一致：待处理 / 待核实 / 今日完成", () => {
    expect(METRIC_CARDS.map((c) => c.label)).toEqual(["待处理", "待核实", "今日完成"]);
  });
});

describe("待办事项", () => {
  it("五项、顺序与概念图一致，且举报审核带角标", () => {
    expect(TODO_ENTRIES.map((e) => e.label)).toEqual([
      "举报审核",
      "内容巡查",
      "用户管理",
      "公告管理",
      "敏感词管理",
    ]);
    expect(TODO_ENTRIES.filter((e) => e.badgeFrom).map((e) => e.tab)).toEqual(["reports"]);
  });

  it("副标题：有待处理数说数量，否则用静态描述", () => {
    const reports = TODO_ENTRIES[0];
    expect(todoSubtitle(reports, { pending: 3 })).toBe("3 条待处理");
    expect(todoSubtitle(reports, { pending: 0 })).toBe("处理用户提交的举报");
    expect(todoSubtitle(reports, {})).toBe("处理用户提交的举报");
    const patrol = TODO_ENTRIES[1];
    expect(todoSubtitle(patrol, { pending: 9 })).toBe("检查违规及下架内容");
  });

  it("入口不重复，且覆盖既有全部面板（能力不减）", () => {
    const tabs = [...TODO_ENTRIES, ...MORE_ENTRIES].map((e) => e.tab);
    expect(new Set(tabs).size).toBe(tabs.length);
    expect(tabs.sort()).toEqual(
      [
        "reports", "patrol", "users", "announcements", "words",
        "overview", "jobs", "shops", "orgs", "ops", "automation", "recycle", "content",
      ].sort()
    );
  });

  it("panelTitle 反查中文名，未知回落「管理」", () => {
    expect(panelTitle("reports")).toBe("举报审核");
    expect(panelTitle("recycle")).toBe("稿件处置");
    expect(panelTitle("nope")).toBe("管理");
  });

  it("页脚免责句与概念图一致", () => {
    expect(ADMIN_HOME_NOTE).toBe("管理操作以服务器权限与最新记录为准。");
  });
});
