/**
 * 运营后台值班台（指南 35）纯函数契约：
 * 指标格式（未知 ≠ 0）、警示判定、待办副标题、工具分组完备性。
 */
import { describe, expect, it } from "vitest";
import {
  ADMIN_HOME_NOTE,
  METRIC_CARDS,
  MORE_ENTRIES,
  MORE_ENTRY_COUNT,
  TODO_ENTRIES,
  TOOL_GROUPS,
  formatMetric,
  isMetricAlert,
  isQueueClear,
  metricTarget,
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

  it("「今日已处置」永不高亮（完成不是告警）", () => {
    expect(isMetricAlert(done, 12)).toBe(false);
  });
});

describe("三个指标的定义", () => {
  it("顺序固定：待处理举报 / 待核实组织 / 今日已处置", () => {
    expect(METRIC_CARDS.map((c) => c.label)).toEqual([
      "待处理举报",
      "待核实组织",
      "今日已处置",
    ]);
  });

  it("每张卡落到正确面板（含特殊筛选落点）", () => {
    expect(metricTarget("pending")).toBe("reports");
    expect(metricTarget("verify")).toBe("orgs");
    expect(metricTarget("doneToday")).toBe("resolved");
  });
});

describe("首屏待办", () => {
  it("只保留四件每天要看的事，顺序即优先级", () => {
    expect(TODO_ENTRIES.map((e) => e.label)).toEqual([
      "举报处理",
      "内容巡查",
      "用户管理",
      "组织认领",
    ]);
    expect(TODO_ENTRIES.filter((e) => e.badgeFrom).map((e) => e.tab)).toEqual([
      "reports",
      "orgs",
    ]);
  });

  it("副标题带正确量词：举报按条、组织按个", () => {
    const reports = TODO_ENTRIES.find((e) => e.tab === "reports")!;
    expect(todoSubtitle(reports, { pending: 3 })).toBe("3 条待处理");
    expect(todoSubtitle(reports, { pending: 0 })).toBe("处理用户提交的举报");
    expect(todoSubtitle(reports, {})).toBe("处理用户提交的举报");

    const orgs = TODO_ENTRIES.find((e) => e.tab === "orgs")!;
    expect(todoSubtitle(orgs, { verify: 2 })).toBe("2 个组织待核实");
    expect(todoSubtitle(orgs, { verify: 0 })).toBe("官方组织认领审核");

    const patrol = TODO_ENTRIES.find((e) => e.tab === "patrol")!;
    expect(todoSubtitle(patrol, { pending: 9 })).toBe("检查违规、下架与置顶加精");
  });

  it("只有两个计数都拿到且为 0 才算队列清空（未知不冒充清空）", () => {
    expect(isQueueClear({ pending: 0, verify: 0 })).toBe(true);
    expect(isQueueClear({ pending: 1, verify: 0 })).toBe(false);
    expect(isQueueClear({ pending: 0, verify: 1 })).toBe(false);
    expect(isQueueClear({})).toBe(false);
    expect(isQueueClear({ pending: 0 })).toBe(false);
  });
});

describe("更多工具", () => {
  it("按内容 / 系统两组收口，每组四项", () => {
    expect(TOOL_GROUPS.map((g) => g.label)).toEqual(["内容与公告", "数据与运行"]);
    expect(TOOL_GROUPS.map((g) => g.entries.length)).toEqual([4, 4]);
    expect(MORE_ENTRY_COUNT).toBe(8);
  });

  it("入口不重复，且覆盖既有全部面板（能力不减）", () => {
    const tabs = [...TODO_ENTRIES, ...MORE_ENTRIES].map((e) => e.tab);
    expect(new Set(tabs).size).toBe(tabs.length);
    expect(tabs.sort()).toEqual(
      [
        "reports", "patrol", "users", "orgs", "announcements", "words",
        "recycle", "content", "overview", "jobs", "shops", "ops",
      ].sort()
    );
  });
});

describe("标题与免责句", () => {
  it("panelTitle 反查中文名，未知回落「管理」", () => {
    expect(panelTitle("reports")).toBe("举报处理");
    expect(panelTitle("recycle")).toBe("稿件处置");
    expect(panelTitle("nope")).toBe("管理");
  });

  it("页脚免责句与概念图一致", () => {
    expect(ADMIN_HOME_NOTE).toBe("管理操作以服务器权限与最新记录为准。");
  });
});
