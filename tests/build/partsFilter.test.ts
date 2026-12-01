/**
 * B3 服务端筛选构造纯函数契约（src/lib/api/modparts.ts buildPartsFilter）。
 * 口径铁律：恒 status="published"（草稿/下架不依赖"谁在问"）；存在性轴空集 = 恒假
 * 子句而非回落全表；关键词五列 + 旧名历史 + 作者预解析集；引号转义防注入。
 */
import { describe, expect, it } from "vitest";
import { buildPartsFilter } from "../../src/lib/api/modparts";
import { canPreviewModPart } from "../../src/lib/modPartAvailability";

describe("buildPartsFilter：口径与组合", () => {
  it("无条件 = 只锁 published", () => {
    expect(buildPartsFilter({})).toBe('status="published"');
  });

  it("品类档与作者轴各自追加 AND 子句", () => {
    expect(buildPartsFilter({ category: "机娘" })).toBe('status="published" && category="机娘"');
    expect(buildPartsFilter({ authorId: "u1" })).toBe('status="published" && authorId="u1"');
  });

  it("模型文件与图文筛选和品类一起作用于分页", () => {
    expect(buildPartsFilter({ category: "机娘", media: "model" })).toBe(
      'status="published" && category="机娘" && (glbKey!="" && (glbKey!~"/ticket-" || pieceCount>0 || processedKey!=""))'
    );
    expect(buildPartsFilter({ media: "photos" })).toBe(
      'status="published" && glbKey="" && effectPhotos:length>0'
    );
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

describe("改件预览就绪", () => {
  it("保留旧件预览，等新票据文件完成验证后再公开预览", () => {
    expect(canPreviewModPart({ glbKey: "" })).toBe(false);
    expect(canPreviewModPart({ glbKey: "mod-parts/user/old.glb" })).toBe(true);
    expect(canPreviewModPart({ glbKey: "mod-parts/user/ticket-file.glb", pieceCount: 0 })).toBe(false);
    expect(canPreviewModPart({ glbKey: "mod-parts/user/ticket-file.stl", pieceCount: 1 })).toBe(true);
  });
});
