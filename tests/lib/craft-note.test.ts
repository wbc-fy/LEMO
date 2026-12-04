/**
 * 指南 11：公开「制作说明」字段契约。
 * - 读取端 ownedModelSchema 接受 craftNote（旧行缺列天然兼容）
 * - 表单 schema 限 500 字，与迁移 1798000000 的 max 一致
 * - 制作说明是公开列，不得与私密 note/buildLog 混用（隐私口径见 cabinetprivacy）
 */
import { describe, expect, it } from "vitest";
import { ADD_ITEM_DEFAULT, addItemFormSchema } from "../../src/lib/formSchemas";
import { ownedModelSchema } from "../../src/lib/schemas";

const base = {
  id: "om1",
  ownerId: "u1",
  modelName: "星空侦察机甲 LM-01",
  status: "done",
  cover: { gradient: ["#1e3a8a", "#60a5fa"] },
  addedAt: "2026-08-02T10:00:00+08:00",
};

describe("藏品公开制作说明字段", () => {
  it("读取端接受 craftNote，旧行缺列也兼容", () => {
    expect(ownedModelSchema.parse({ ...base, craftNote: "公开说明" }).craftNote).toBe("公开说明");
    expect(ownedModelSchema.parse(base).craftNote).toBeUndefined();
  });

  it("表单限 500 字，与迁移 max 一致", () => {
    const ok = addItemFormSchema.safeParse({ ...ADD_ITEM_DEFAULT, name: "藏品", craftNote: "说".repeat(500) });
    expect(ok.success).toBe(true);
    const tooLong = addItemFormSchema.safeParse({ ...ADD_ITEM_DEFAULT, name: "藏品", craftNote: "说".repeat(501) });
    expect(tooLong.success).toBe(false);
  });

  it("制作说明与私密备注/制作日志是三套独立字段", () => {
    const parsed = ownedModelSchema.parse({
      ...base,
      note: "私密备注",
      buildLog: ["私密日志"],
      craftNote: "公开说明",
    });
    expect(parsed.note).toBe("私密备注");
    expect(parsed.craftNote).toBe("公开说明");
  });
});
