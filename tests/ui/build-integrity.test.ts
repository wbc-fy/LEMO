import { expect, it, vi } from "vitest";
import { getBuildModels, getBuildModelDetail } from "@/lib/api/build";
import { buildModelCmsSchema } from "@/lib/schemas";

const { boot, rows } = vi.hoisted(() => ({ boot: vi.fn(), rows: vi.fn() }));
vi.mock("@/lib/api/core", async original => ({
  ...await original<typeof import("@/lib/api/core")>(),
  remoteBoot: boot,
  listRows: rows,
}));

it.each([false, true])("没有水口标注时列表与详情都不能宣称已验证或承诺时长，联网 %s", async remote => {
  boot.mockResolvedValue(remote);
  const cms = {
    id: "model1", modelId: "lm01", name: "线上展示名", integrity: "verified",
    series: "机甲", category: "机甲", difficulty: 5, cover: { gradient: ["#000", "#fff"] },
    sourceNote: "旧核验说明", estQuickMinutes: 5, partsCount: 234, stepsCount: 234,
  };
  buildModelCmsSchema.parse(cms);
  rows.mockResolvedValueOnce([cms]).mockResolvedValueOnce([cms]).mockResolvedValue([]);
  const summary = (await getBuildModels()).find(m => m.id === "lm01");
  const detail = await getBuildModelDetail("lm01");
  if (remote) expect(rows).toHaveBeenCalledTimes(2);
  for (const model of [summary, detail]) {
    expect(model?.integrity).toBe("beta");
    expect(model?.estQuickMinutes).toBeUndefined();
    if (remote) expect(model?.name).toBe("线上展示名");
  }
  expect(detail?.sourceNote).toContain("暂未标注");
  expect(detail?.parts.some(p => p.gates?.length)).toBe(false);
  const other = await getBuildModelDetail("lm02");
  expect(other?.parts.some(p => p.gates?.length)).toBe(true);
});
