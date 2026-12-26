/**
 * B3 服务端筛选构造纯函数契约（src/lib/api/modparts.ts buildPartsFilter）。
 * 口径铁律：恒 status="published"（草稿/下架不依赖"谁在问"）；存在性轴空集 = 恒假
 * 子句而非回落全表；关键词五列 + 旧名历史 + 作者预解析集；引号转义防注入。
 */
import { describe, expect, it } from "vitest";
import { buildPartsFilter } from "../../src/lib/api/modparts";

describe("buildPartsFilter：口径与组合", () => {
  it("无条件 = 只锁 published", () => {
    expect(buildPartsFilter({})).toBe('status="published"');
  });

  it("品类档与作者轴各自追加 AND 子句", () => {
    expect(buildPartsFilter({ category: "机娘" })).toBe('status="published" && category="机娘"');
    expect(buildPartsFilter({ authorId: "u1" })).toBe('status="published" && authorId="u1"');
  });

  describe("Batch 02B：多品类（同维度 OR）", () => {
    it("两个品类 = OR 组；跨维度仍 AND（与作者/类型组合）", () => {
      expect(buildPartsFilter({ categories: ["机娘", "原创"] })).toBe(
        'status="published" && (category="原创" || category="机娘")'
      );
      expect(buildPartsFilter({ categories: ["机娘", "原创"], authorId: "u1" })).toBe(
        'status="published" && (category="原创" || category="机娘") && authorId="u1"'
      );
      expect(buildPartsFilter({ categories: ["机娘"], kind: "photo" })).toBe(
        'status="published" && category="机娘" && glbKey=""'
      );
    });

    it("多选去重 + 码点排序规范化：点选顺序不同 → 同一个查询子句", () => {
      const a = buildPartsFilter({ categories: ["原创", "机娘", "机娘"] });
      const b = buildPartsFilter({ categories: ["机娘", "原创"] });
      expect(a).toBe(b);
      expect(a).toBe('status="published" && (category="原创" || category="机娘")');
    });

    it("白名单外的品类被丢弃；全被丢弃 = 不拼品类子句（= 全部）", () => {
      expect(buildPartsFilter({ categories: ["机娘", "不存在的品类"] })).toBe(
        'status="published" && category="机娘"'
      );
      expect(buildPartsFilter({ categories: ["不存在的品类", "", "   "] })).toBe('status="published"');
      expect(buildPartsFilter({ categories: [] })).toBe('status="published"');
    });

    it("空数组/非字符串混入不产生 SQL 片段；值与 q() 同样转义", () => {
      const f = buildPartsFilter({ categories: ["机娘", 42 as unknown as string, null as unknown as string] });
      expect(f).toBe('status="published" && category="机娘"');
      expect(f).not.toContain("42");
      expect(f).not.toContain("null");
    });

    it("categories 与 category 同时给：以 categories 为准", () => {
      expect(buildPartsFilter({ category: "原创", categories: ["机娘"] })).toBe(
        'status="published" && category="机娘"'
      );
    });

    it("旧调用方的单品类参数行为不变（不产生 OR 括号）", () => {
      expect(buildPartsFilter({ category: "手办/雕像" })).toBe('status="published" && category="手办/雕像"');
      // 白名单外的单品类同样被丢弃（防"UI 能选、服务端不认"的反向漂移）
      expect(buildPartsFilter({ category: "不存在的品类" })).toBe('status="published"');
    });
  });

  it("机体反查空集 = 恒假子句（该机体无关联不能回落全表）", () => {
    expect(buildPartsFilter({ partIds: [] })).toBe('status="published" && id=""');
  });

  it("机体反查非空 = id OR 组", () => {
    expect(buildPartsFilter({ partIds: ["a", "b"] })).toBe(
      'status="published" && (id="a" || id="b")'
    );
  });

  it("关键词 = 五列 LIKE OR 组（含旧名历史 titleHistory）", () => {
    const f = buildPartsFilter({ keyword: "旧名" });
    expect(f).toBe(
      'status="published" && (title~"旧名" || intro~"旧名" || fitText~"旧名" || titleHistory~"旧名" || category~"旧名")'
    );
  });

  it("关键词命中作者预解析集 = 追加 authorId OR 子句；空集不拼", () => {
    const withAuthors = buildPartsFilter({ keyword: "王", authorIds: ["u1", "u2"] });
    expect(withAuthors.endsWith('|| (authorId="u1" || authorId="u2"))')).toBe(true);
    const noAuthors = buildPartsFilter({ keyword: "王", authorIds: [] });
    expect(noAuthors).not.toContain("authorId=");
  });

  it("关键词 trim 后空 = 不拼 LIKE 组", () => {
    expect(buildPartsFilter({ keyword: "   " })).toBe('status="published"');
  });

  it("指南 03 作品类型：3D 体验复用详情页同一可预览判据", () => {
    expect(buildPartsFilter({ kind: "model" })).toBe(
      'status="published" && (glbKey!="" && (glbKey!~"/ticket-" || pieceCount>0 || processedKey!=""))'
    );
  });

  it("指南 03 图文展示 = 无模型文件；kind=all 不追加子句", () => {
    expect(buildPartsFilter({ kind: "photo" })).toBe('status="published" && glbKey=""');
    expect(buildPartsFilter({ kind: "all" })).toBe('status="published"');
  });

  it("双引号与反斜杠转义（filter 注入防线，core.q 同款）", () => {
    const f = buildPartsFilter({ keyword: 'a"b\\c' });
    expect(f).toContain('title~"a\\"b\\\\c"');
  });

  it("全组合顺序稳定：口径 → 品类 → 作者 → 存在性 → 关键词", () => {
    const f = buildPartsFilter({
      category: "原创",
      authorId: "u1",
      partIds: ["p1"],
      keyword: "k",
      authorIds: ["u9"],
    });
    expect(f).toBe(
      'status="published" && category="原创" && authorId="u1" && (id="p1") && ' +
        '(title~"k" || intro~"k" || fitText~"k" || titleHistory~"k" || category~"k" || (authorId="u9"))'
    );
  });
});
it("改件名称、旧名、简介和适配信息扩展同义词，保留发布与分类限制", () => {
  const filter = buildPartsFilter({ keyword: "巨乳 白毛", category: "机娘" });
  expect(filter).toContain('status="published" && category="机娘"');
  for (const field of ["title", "titleHistory", "intro", "fitText"]) expect(filter).toContain(field + '~"胸大"');
  expect(filter).toContain('fitText~"白发"');
});
