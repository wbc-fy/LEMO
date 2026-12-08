/**
 * 改件作者名的回退契约（Batch 01 复审整改：文档必须与实现一致）
 *
 * 三层各管一段，任何一层写错都会让「昵称选填」的账户显示成空白或「设计师」：
 *   1) PB 富化：`mapPartRow` 取 users.name，**为空回落 users.handle**（11-17 起昵称选填）；
 *   2) 作者行缺失（用户被删/无权限）：authorName/authorHandle 都是 undefined；
 *   3) 渲染层：`ModPartCard` 的 `part.authorName || "设计师"` 才算最后兜底。
 * 本文件锁第 1、2 层；第 3 层见 tests/ui/modpart-card-discovery.test.tsx。
 */
import { describe, expect, it } from "vitest";
import { mapPartRow } from "../../src/lib/api/modparts/catalog";

const raw = {
  id: "mp1",
  authorId: "u1",
  title: "MG 巴巴托斯 头部改件",
  license: "online",
  status: "published",
  effectPhotos: [],
};

const noKits = new Map<string, string[]>();

describe("mapPartRow 作者名回落", () => {
  it("有昵称：authorName=昵称，authorHandle=handle", () => {
    const part = mapPartRow(raw, noKits, new Map([["u1", { id: "u1", name: "阿澈的机库", handle: "seed_ache" }]]));
    expect(part?.authorName).toBe("阿澈的机库");
    expect(part?.authorHandle).toBe("seed_ache");
  });

  it("昵称为空：authorName 回落 handle（不能留空串给 UI 当「设计师」）", () => {
    const part = mapPartRow(raw, noKits, new Map([["u1", { id: "u1", name: "", handle: "seed_ache" }]]));
    expect(part?.authorName).toBe("seed_ache");
    expect(part?.authorHandle).toBe("seed_ache");
  });

  it("昵称与 handle 都空：authorName 是空串，交渲染层回落「设计师」", () => {
    const part = mapPartRow(raw, noKits, new Map([["u1", { id: "u1", name: "", handle: "" }]]));
    expect(part?.authorName).toBe("");
    expect(part?.authorHandle).toBe("");
  });

  it("作者行缺失：两个字段都是 undefined，同样落渲染层兜底", () => {
    const part = mapPartRow(raw, noKits, new Map());
    expect(part?.authorName).toBeUndefined();
    expect(part?.authorHandle).toBeUndefined();
  });
});
