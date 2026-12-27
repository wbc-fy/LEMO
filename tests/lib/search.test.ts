/**
 * 指南 02 全局搜索的纯函数契约：
 * 历史解析/合并、URL 解析、模型与设计师客户端过滤、笔记搜索匹配口径。
 */
import { describe, expect, it } from "vitest";
import {
  rankSearchKits,
  rankSearchNotes,
  rankSearchUsers,
  filterSearchUsers,
  filterSearchModels,
  parseSearchHistory,
  parseSearchUrl,
  pushSearchHistory,
  SEARCH_HISTORY_LIMIT,
  splitSearchHighlight,
} from "../../src/features/search/searchUtils";
import { buildSearchPostFilter, matchSearchPost } from "../../src/lib/api/posts/queries";
import type { BuildModelSummary, Post } from "../../src/lib/types";
import type { ModPartDesigner } from "../../src/lib/api/modparts/catalog";

const model = (over: Partial<BuildModelSummary>): BuildModelSummary => ({
  id: "m1",
  name: "星空侦察机甲 LM-01",
  series: "星空侦察系列",
  category: "高达/机甲",
  difficulty: 3,
  cover: { gradient: ["#1e3a8a", "#60a5fa"] },
  integrity: "verified",
  partsCount: 100,
  stepsCount: 234,
  ...over,
});

const designer = (over: Partial<ModPartDesigner>): ModPartDesigner => ({
  id: "u1",
  handle: "suzaku",
  name: "朱雀流",
  worksCount: 2,
  ...over,
});

describe("搜索历史（本机保存）", () => {
  it("坏 JSON / 非数组 / 非字符串 / 超长项都丢弃", () => {
    expect(parseSearchHistory(null)).toEqual([]);
    expect(parseSearchHistory("not-json")).toEqual([]);
    expect(parseSearchHistory(JSON.stringify({ a: 1 }))).toEqual([]);
    expect(parseSearchHistory(JSON.stringify(["高达", 3, null, "机娘", "x".repeat(41)]))).toEqual(["高达", "机娘"]);
  });

  it("去重并限制条数", () => {
    const raw = JSON.stringify(["a", "a", "b", ...Array.from({ length: 20 }, (_, i) => `w${i}`)]);
    const list = parseSearchHistory(raw);
    expect(list.length).toBe(SEARCH_HISTORY_LIMIT);
    expect(list[0]).toBe("a");
    expect(list[1]).toBe("b");
  });

  it("提交新词置顶去重；空词不写", () => {
    expect(pushSearchHistory(["机动", "机娘"], " 机娘 ")).toEqual(["机娘", "机动"]);
    expect(pushSearchHistory(["机动"], "   ")).toEqual(["机动"]);
  });
});

describe("URL 解析", () => {
  it("取 q 去空白、未知 tab 兜底综合", () => {
    expect(parseSearchUrl("?tab=users")).toEqual({ q: "", tab: "users" });
    expect(parseSearchUrl("?q=%20%E9%AB%98%E8%BE%BE%20&tab=designers")).toEqual({ q: "高达", tab: "users" });
    expect(parseSearchUrl("?tab=unknown")).toEqual({ q: "", tab: "all" });
    expect(parseSearchUrl("")).toEqual({ q: "", tab: "all" });
  });
});

describe("联想法高亮切分", () => {
  it("只切第一处命中，大小写不敏感", () => {
    expect(splitSearchHighlight("MG 强袭自由高达", "强袭")).toEqual([
      { text: "MG ", hit: false },
      { text: "强袭", hit: true },
      { text: "自由高达", hit: false },
    ]);
    expect(splitSearchHighlight("FW GUNDAM CONVERGE", "gundam")).toEqual([
      { text: "FW ", hit: false },
      { text: "GUNDAM", hit: true },
      { text: " CONVERGE", hit: false },
    ]);
    expect(splitSearchHighlight("高达 高达", "高达")).toEqual([
      { text: "高达", hit: true },
      { text: " 高达", hit: false },
    ]);
  });

  it("命中在首尾时不产生空段；空词/未命中原样返回", () => {
    expect(splitSearchHighlight("机娘", "机")).toEqual([{ text: "机", hit: true }, { text: "娘", hit: false }]);
    expect(splitSearchHighlight("机娘", "娘")).toEqual([{ text: "机", hit: false }, { text: "娘", hit: true }]);
    expect(splitSearchHighlight("机娘", "  ")).toEqual([{ text: "机娘", hit: false }]);
    expect(splitSearchHighlight("机娘", "坦克")).toEqual([{ text: "机娘", hit: false }]);
  });
});

describe("客户端过滤（模型 / 设计师）", () => {
  it("模型按名称/系列/品类匹配，空词恒空", () => {
    const models = [model({}), model({ id: "m2", name: "沙漠坦克", series: "军模", category: "军事" })];
    expect(filterSearchModels(models, "侦察").map((m) => m.id)).toEqual(["m1"]);
    expect(filterSearchModels(models, "军事").map((m) => m.id)).toEqual(["m2"]);
    expect(filterSearchModels(models, "  ")).toEqual([]);
  });

  it("设计师按昵称/乐模号匹配", () => {
    const list = [designer({}), designer({ id: "u2", name: "月见模型工坊", handle: "moon" })];
    expect(filterSearchUsers(list, "suzaku").map((d) => d.id)).toEqual(["u1"]);
    expect(filterSearchUsers(list, "月见").map((d) => d.id)).toEqual(["u2"]);
  });
});

describe("笔记搜索口径", () => {
  const post = (over: Partial<Post>): Post => ({
    id: "p1",
    board: "作品展示",
    kind: "gallery",
    title: "LM-01 素组完成",
    authorId: "u1",
    authorName: "朱雀流",
    authorAvatar: { gradient: ["#2e65cf", "#7aa5f0"] },
    time: "2026-12-01",
    lastReplyTime: "2026-12-01",
    likes: 0,
    views: 0,
    excerpt: "肩甲接缝处理心得",
    covers: [],
    tags: ["素组", "打磨"],
    comments: [],
    ...over,
  });

  it("服务端 filter 覆盖标题/摘要/作者名/标签 JSON 元素", () => {
    const filter = buildSearchPostFilter("打磨");
    expect(filter).toContain('title~"打磨"');
    expect(filter).toContain('excerpt~"打磨"');
    expect(filter).toContain('authorName~"打磨"');
    expect(filter).toContain('tags~"\\"打磨\\""');
    expect(buildSearchPostFilter("   ")).toBe("");
  });

  it("客户端等价匹配命中摘要与标签（不只标题/作者）", () => {
    expect(matchSearchPost(post({}), "接缝")).toBe(true);
    expect(matchSearchPost(post({}), "素组")).toBe(true);
    expect(matchSearchPost(post({}), "不存在")).toBe(false);
    expect(matchSearchPost(post({}), "  ")).toBe(false);
  });
  it("多词可跨标题和标签，保留完整标签，不命中广告", () => {
    expect(buildSearchPostFilter("LM-01 打磨")).toContain(' && (title~"打磨"');
    expect(matchSearchPost(post({}), "lm-01 打磨")).toBe(true);
    expect(matchSearchPost(post({}), "lm-01 缺词")).toBe(false);
    expect(matchSearchPost(post({ tags: ["A B"] }), "A B")).toBe(true);
    expect(matchSearchPost(post({ isAd: true }), "素组")).toBe(false);
  });

  it("口语、标签、英文同义词互搜，不把体型或相关词当成同义词", () => {
    for (const keyword of ["奶子大的", "胸大", "巨乳", "large bust"]) {
      expect(matchSearchPost(post({ tags: ["胸部丰满"] }), keyword)).toBe(true);
      expect(matchSearchPost(post({ excerpt: "大胸版" }), keyword)).toBe(true);
      expect(matchSearchPost(post({ tags: ["身材丰满", "圆润"] }), keyword)).toBe(false);
      expect(buildSearchPostFilter(keyword)).toContain('excerpt~"巨乳"');
    }
    expect(matchSearchPost(post({ title: "银发", tags: ["猫耳"] }), "银毛猫耳")).toBe(true);
    expect(matchSearchPost(post({ title: "银发" }), "银毛猫耳")).toBe(false);
    expect(filterSearchModels([model({ name: "重剑" })], "大剑")).toHaveLength(1);
  });

  it("长组合保留每个原词和标准标签，限制 PB 表达式规模", () => {
    const filter = buildSearchPostFilter("巨乳 白毛 猫耳 长腿 御姐 双马尾");
    for (const term of ["巨乳", "胸部丰满", "白毛", "白发", "猫耳", "长腿", "御姐", "双马尾"])
      expect(filter).toContain('title~"' + term + '"');
    expect(filter.match(/title~/g)?.length).toBeLessThanOrEqual(20);
  });

  it("模型型号精确匹配优先，保留别名等远程结果", () => {
    const kits = [{ id: "a", name: "其他" }, { id: "b", name: "机甲", machineCode: "LM-01" }];
    expect(rankSearchKits(kits, "lm-01")).toEqual([kits[1], kits[0]]);
  });

  it("标题精确、前缀、标签、摘要依次排列，保留同分顺序及远程额外命中", () => {
    const items = [post({ title: "其他", tags: [], excerpt: "打磨" }), post({}), post({ title: "打磨技巧" }),
      post({ title: "打磨" }), post({ id: "p2" }), post({ title: "其他", tags: [] })];
    expect(rankSearchNotes(items, "打磨")).toEqual([items[3], items[2], items[1], items[4], items[0], items[5]]);
    expect(filterSearchModels([model({})], "机甲 ＬＭ-０１")).toHaveLength(1);
    const exact = designer({ handle: "su" });
    expect(rankSearchUsers([designer({}), exact], "SU")[0]).toBe(exact);
  });
});
