import { expect, it, vi } from "vitest";
import { quickBinding } from "@lemo/cabinet/links";
import { partInteractions } from "@/lib/api/modparts/interactions";

const state = vi.hoisted(() => ({ owner:"alice", create:vi.fn(), delete:vi.fn(), getList:vi.fn() }));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => state.owner, pb: () => ({ collection: () => state }),
}));
vi.mock("@/lib/api/core", () => ({
  q: JSON.stringify, rk: () => "request", remoteBoot: async () => true,
  isUniqueConflict: (err: unknown) => err === "duplicate",
}));
vi.mock("@/lib/api/modparts/catalog", () => ({}));

it("快捷关联保留其他改件，重试幂等，隐藏占位和既有关联不会被覆盖", () => {
  const kit = "kit:sitefixture0001";
  expect(quickBinding(kit,true,"",["part:sitefixture0001"])).toBe("add");
  expect(quickBinding(kit,true,"",[kit])).toBe("unchanged");
  expect(quickBinding("normal",true,"",[])).toBe("catalog");
  expect(() => quickBinding(kit,false,"",[])).toThrow();
  expect(() => quickBinding(kit,true,"normal",[])).toThrow();
  expect(() => quickBinding("normal",false,"",["hidden-kit:r"])).toThrow();
  for (const id of ["hidden-kit:r","kit:short","part:sitefixture0001"])
    expect(() => quickBinding(id,true,"",[])).toThrow();
});

for (const table of ["mod_part_likes","mod_part_favorites"] as const) {
  it(table+" 等待期间换号不写入，重复提交和已删除的回执幂等", async () => {
    state.owner = "alice";
    vi.clearAllMocks();
    const { set } = partInteractions(table);
    await expect(set("p",true,"alice",async () => { state.owner = "bob"; })).rejects.toThrow("登录状态");
    expect(state.create).not.toHaveBeenCalled();
    state.owner = "alice";
    state.getList.mockImplementationOnce(async () => { state.owner = "bob"; return { items:[{id:"a"}] }; });
    await expect(set("p",false,"alice")).rejects.toThrow("登录状态");
    expect(state.delete).not.toHaveBeenCalled();
    state.owner = "alice";
    state.create.mockRejectedValueOnce("duplicate");
    expect(await set("p",true,"alice")).toBe("alice");
    state.getList.mockResolvedValueOnce({ items:[{id:"a"}] });
    state.delete.mockRejectedValueOnce({status:404});
    expect(await set("p",false,"alice")).toBe("alice");
  });
}
