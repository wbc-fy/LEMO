// @vitest-environment happy-dom
/**
 * 改件发现页 Batch 02C：搜索历史 + 排序偏好的本地持久化契约。
 *
 * 两块都是"不可信 localStorage 输入"：
 *  - 历史：坏 JSON / 非数组 / 脏项 / 超长 / 重复 / 超过 10 条都要安全收敛；
 *    只记录明确提交（空白词不记录），单条删除与全部清除都要真的落到存储。
 *  - 排序偏好：只存合法枚举，非法值回落综合；优先级 = 快照 > 偏好 > 默认。
 *  - 隐私模式（getItem/setItem 抛错）不能把页面带崩。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MODPART_SEARCH_HISTORY_KEY,
  MODPART_SEARCH_HISTORY_LIMIT,
  addModPartSearchHistory,
  clearModPartSearchHistory,
  parseModPartSearchHistory,
  readModPartSearchHistory,
  removeModPartSearchHistory,
  writeModPartSearchHistory,
} from "../../src/features/modparts/modPartSearchHistoryStore";
import {
  MODPART_SORT_PREF_KEY,
  parseModPartSortPreference,
  readModPartSortPreference,
  resolveInitialSort,
  writeModPartSortPreference,
} from "../../src/features/modparts/modPartSortPreference";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("搜索历史 · 解析不可信输入", () => {
  it("空值 / 坏 JSON / 非数组 → 空历史", () => {
    expect(parseModPartSearchHistory(null)).toEqual([]);
    expect(parseModPartSearchHistory("")).toEqual([]);
    expect(parseModPartSearchHistory("not-json")).toEqual([]);
    expect(parseModPartSearchHistory('{"a":1}')).toEqual([]);
    expect(parseModPartSearchHistory("42")).toEqual([]);
  });

  it("去空白、丢非字符串/空词/超长词、去重且保持原有顺序", () => {
    const raw = JSON.stringify([
      "  机娘 ",
      "",
      "   ",
      42,
      null,
      "机娘",
      "a".repeat(41),
      "手办/雕像",
      { word: "x" },
    ]);
    expect(parseModPartSearchHistory(raw)).toEqual(["机娘", "手办/雕像"]);
  });

  it("最多保留 10 条（超出部分丢弃）", () => {
    const raw = JSON.stringify(Array.from({ length: 14 }, (_, i) => `关键词 ${i}`));
    const parsed = parseModPartSearchHistory(raw);
    expect(parsed).toHaveLength(MODPART_SEARCH_HISTORY_LIMIT);
    expect(parsed[0]).toBe("关键词 0");
  });
});

describe("搜索历史 · 新增/删除", () => {
  it("空白词不记录（返回原列表，不发生写入）", () => {
    const list = ["机娘"];
    expect(addModPartSearchHistory(list, "")).toBe(list);
    expect(addModPartSearchHistory(list, "   ")).toBe(list);
  });

  it("新词置顶、重复项只保留一条（大小写不同视为不同词）", () => {
    const a = addModPartSearchHistory(["机娘", "手办"], "高达");
    expect(a).toEqual(["高达", "机娘", "手办"]);
    const b = addModPartSearchHistory(a, "机娘");
    expect(b).toEqual(["机娘", "高达", "手办"]);
    const c = addModPartSearchHistory(b, "MG");
    const d = addModPartSearchHistory(c, "mg");
    expect(d).toEqual(["mg", "MG", "机娘", "高达", "手办"]);
  });

  it("超过上限时挤掉最旧的一条", () => {
    let list: string[] = [];
    for (let i = 0; i < 12; i += 1) list = addModPartSearchHistory(list, `词${i}`);
    expect(list).toHaveLength(10);
    expect(list[0]).toBe("词11");
    expect(list).not.toContain("词0");
    expect(list).not.toContain("词1");
  });

  it("单条删除只影响目标词", () => {
    expect(removeModPartSearchHistory(["机娘", "手办", "高达"], "手办")).toEqual(["机娘", "高达"]);
    expect(removeModPartSearchHistory(["机娘"], "不存在")).toEqual(["机娘"]);
  });
});

describe("搜索历史 · localStorage 读写", () => {
  it("写入后可读回；清除后为空", () => {
    writeModPartSearchHistory(["机娘", "手办"]);
    expect(readModPartSearchHistory()).toEqual(["机娘", "手办"]);
    clearModPartSearchHistory();
    expect(window.localStorage.getItem(MODPART_SEARCH_HISTORY_KEY)).toBeNull();
    expect(readModPartSearchHistory()).toEqual([]);
  });

  it("存储里是脏数据时按空历史处理（不炸页面）", () => {
    window.localStorage.setItem(MODPART_SEARCH_HISTORY_KEY, "{{{");
    expect(readModPartSearchHistory()).toEqual([]);
  });

  it("隐私模式：getItem/setItem/removeItem 抛错都被吞掉", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(readModPartSearchHistory()).toEqual([]);
    expect(() => writeModPartSearchHistory(["机娘"])).not.toThrow();
    expect(() => clearModPartSearchHistory()).not.toThrow();
  });

  it("键名独立于全局搜索历史（互不稀释 10 条上限）", () => {
    expect(MODPART_SEARCH_HISTORY_KEY).toBe("lemo.modparts.search.history.v1");
    expect(MODPART_SEARCH_HISTORY_KEY).not.toContain("lemo.search.history");
  });
});

describe("排序偏好 · 只认合法枚举", () => {
  it("三个合法值原样读回", () => {
    for (const sort of ["comprehensive", "latest", "hot"] as const) {
      expect(parseModPartSortPreference(sort)).toBe(sort);
      expect(parseModPartSortPreference(` ${sort} `)).toBe(sort);
    }
  });

  it("非法 / 污染值 → null（回落综合，不写进存储）", () => {
    for (const bad of ["", "popular", "COMPREHENSIVE", "-created,id", "-created,id;DROP TABLE", "null"]) {
      expect(parseModPartSortPreference(bad), bad).toBeNull();
    }
    expect(parseModPartSortPreference(null)).toBeNull();
  });

  it("写入只接受合法值；读回非法存储值 → null", () => {
    writeModPartSortPreference("hot");
    expect(readModPartSortPreference()).toBe("hot");
    // 绕过 API 直接写坏值：读取侧仍要兜住
    window.localStorage.setItem(MODPART_SORT_PREF_KEY, "rankScore");
    expect(readModPartSortPreference()).toBeNull();
    writeModPartSortPreference("rankScore" as never);
    expect(window.localStorage.getItem(MODPART_SORT_PREF_KEY)).toBe("rankScore");
  });

  it("隐私模式读写不抛错", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(readModPartSortPreference()).toBeNull();
    expect(() => writeModPartSortPreference("latest")).not.toThrow();
  });
});

describe("首屏排序优先级：快照 > 本地偏好 > 默认综合", () => {
  it("合法快照压过本地偏好（不得用偏好解释快照里已加载的数据）", () => {
    expect(resolveInitialSort("latest", "hot")).toBe("latest");
    expect(resolveInitialSort("comprehensive", "hot")).toBe("comprehensive");
  });

  it("没有快照时用合法偏好", () => {
    expect(resolveInitialSort(null, "hot")).toBe("hot");
    expect(resolveInitialSort(undefined, "latest")).toBe("latest");
  });

  it("快照排序非法/缺失时回落到偏好；都非法 → 综合", () => {
    expect(resolveInitialSort("popular" as never, "hot")).toBe("hot");
    expect(resolveInitialSort(null, "rankScore" as never)).toBe("comprehensive");
    expect(resolveInitialSort(null, null)).toBe("comprehensive");
  });

  it("v1 快照迁移出的 latest 仍然是合法快照排序", () => {
    expect(resolveInitialSort("latest", "hot")).toBe("latest");
  });
});
