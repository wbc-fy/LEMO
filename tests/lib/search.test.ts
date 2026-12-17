/**
 * 指南 02 全局搜索的纯函数契约：
 * 历史解析/合并、URL 解析、模型与设计师客户端过滤、笔记搜索匹配口径。
 */
import { describe, expect, it } from "vitest";
import {
  rankSearchKits,
  rankSearchNotes,
  rankSearchDesigners,
  filterSearchDesigners,
  filterSearchModels,
  parseSearchHistory,
  parseSearchUrl,
  pushSearchHistory,
  SEARCH_HISTORY_LIMIT,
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
    expect(parseSearchUrl("?q=%20%E9%AB%98%E8%BE%BE%20&tab=designers")).toEqual({ q: "高达", tab: "designers" });
    expect(parseSearchUrl("?tab=unknown")).toEqual({ q: "", tab: "all" });
    expect(parseSearchUrl("")).toEqual({ q: "", tab: "all" });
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
    expect(filterSearchDesigners(list, "suzaku").map((d) => d.id)).toEqual(["u1"]);
    expect(filterSearchDesigners(list, "月见").map((d) => d.id)).toEqual(["u2"]);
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
    expect(rankSearchDesigners([designer({}), exact], "SU")[0]).toBe(exact);
  });
});
