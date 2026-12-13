/**
 * syncModPartKits 写序契约（P4 复审阻断项）：先建/更新成功，再删多余项。
 *
 * 旧实现"先删后建"：任一 create/update 失败时旧关联已被删掉，作者续编读回机体为空、
 * 反查为空。这里用 mock 断言调用顺序（真 PB 的关联规则与查询由
 * tests/pocketbase/community.integration.mjs 的 P4 用例覆盖）。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    core: {
      remoteBoot: vi.fn(async () => true),
      listRows: vi.fn(),
      q: vi.fn((value: string) => `"${value}"`),
      demoLocal: vi.fn(() => false),
      isIntentionalMock: vi.fn(() => false),
      mockReturn: vi.fn((value: unknown) => value),
      result: vi.fn((value: unknown) => value),
      rk: vi.fn(() => "rk"),
      deriveAvatarCover: vi.fn(() => undefined),
      derivePhotoList: vi.fn(() => []),
    },
    links: {
      create: vi.fn(async (data: { kitId: string }) => {
        calls.push(`create:${data.kitId}`);
        return data;
      }),
      update: vi.fn(async (id: string, data: unknown) => {
        calls.push(`update:${id}`);
        return data;
      }),
      delete: vi.fn(async (id: string) => {
        calls.push(`delete:${id}`);
      }),
    },
  };
});

vi.mock("../../src/lib/api/core", () => h.core);
vi.mock("../../src/lib/pocketbase", () => ({ pb: () => ({ collection: () => h.links }) }));

import { syncModPartKits } from "../../src/lib/api/modparts/catalog";

const declaration = { claim: "confirmed" as const, conditions: "", evidence: "说明书" };

beforeEach(() => {
  h.calls.length = 0;
  h.core.remoteBoot.mockResolvedValue(true);
  h.core.listRows.mockResolvedValue([]);
  h.links.create.mockReset().mockImplementation(async (data: { kitId: string }) => {
    h.calls.push(`create:${data.kitId}`);
    return data;
  });
  h.links.update.mockReset().mockImplementation(async (id: string, data: unknown) => {
    h.calls.push(`update:${id}`);
    return data;
  });
  h.links.delete.mockReset().mockImplementation(async (id: string) => {
    h.calls.push(`delete:${id}`);
  });
});

describe("syncModPartKits：先建后删", () => {
  it("create 失败 → 不删旧关联（不会留下机体全丢的半成品）", async () => {
    h.core.listRows.mockResolvedValue([{ id: "l_old", kitId: "kit_old" }]);
    h.links.create.mockImplementation(async (data: { kitId: string }) => {
      h.calls.push(`create:${data.kitId}`);
      throw new Error("mock: create failed");
    });
    await expect(syncModPartKits("part_1", ["kit_new"])).resolves.toBe(false);
    expect(h.calls).toEqual(["create:kit_new"]);
    expect(h.links.delete).not.toHaveBeenCalled();
  });

  it("update 失败 → 不删旧关联", async () => {
    h.core.listRows.mockResolvedValue([
      { id: "l_old", kitId: "kit_old" },
      { id: "l_keep", kitId: "kit_keep", claim: "unverified", conditions: "", evidence: "" },
    ]);
    h.links.update.mockImplementation(async (id: string) => {
      h.calls.push(`update:${id}`);
      throw new Error("mock: update failed");
    });
    await expect(syncModPartKits("part_1", ["kit_keep"], { kit_keep: declaration })).resolves.toBe(false);
    expect(h.calls).toEqual(["update:l_keep"]);
    expect(h.links.delete).not.toHaveBeenCalled();
  });

  it("全部建/更新成功后才删多余项（写操作全部先于 delete）", async () => {
    h.core.listRows.mockResolvedValue([
      { id: "l_old", kitId: "kit_old" },
      { id: "l_keep", kitId: "kit_keep", claim: "unverified", conditions: "", evidence: "" },
    ]);
    await expect(syncModPartKits("part_1", ["kit_keep", "kit_new"], { kit_keep: declaration })).resolves.toBe(true);
    expect(h.calls).toEqual(["update:l_keep", "create:kit_new", "delete:l_old"]);
    expect(h.links.create).toHaveBeenCalledWith({ partId: "part_1", kitId: "kit_new" });
    expect(h.links.update).toHaveBeenCalledWith("l_keep", declaration);
    expect(h.links.delete).toHaveBeenCalledWith("l_old");
  });

  it("声明未变化 → 不空写；仍只删除被取消的机体", async () => {
    h.core.listRows.mockResolvedValue([
      { id: "l_old", kitId: "kit_old" },
      { id: "l_keep", kitId: "kit_keep", ...declaration },
    ]);
    await expect(syncModPartKits("part_1", ["kit_keep"], { kit_keep: declaration })).resolves.toBe(true);
    expect(h.calls).toEqual(["delete:l_old"]);
  });

  it("离线（非远程）→ false，不发起任何写", async () => {
    h.core.remoteBoot.mockResolvedValue(false);
    await expect(syncModPartKits("part_1", ["kit_new"])).resolves.toBe(false);
    expect(h.calls).toEqual([]);
  });
});
