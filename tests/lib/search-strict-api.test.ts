import { describe, expect, it, vi } from "vitest";

/**
 * 搜索严格接口（V3.1.5 P2 第四批）：
 * 远程请求异常时 strict=true 必须抛出（搜索页据此区分"失败"与"空结果"），
 * 默认（strict=false）仍返回空页/空数组，保持其它消费方的离线演示契约。
 */
const state = vi.hoisted(() => ({ fail: true }));

vi.mock("../../src/lib/pocketbase", () => ({
  pb: () => ({
    collection: () => ({
      getList: async () => {
        if (state.fail) throw Object.assign(new Error("network down"), { status: 0 });
        return { items: [], totalItems: 0, totalPages: 0, page: 1, perPage: 24 };
      },
      getOne: async () => {
        throw new Error("not used");
      },
    }),
  }),
}));

vi.mock("../../src/lib/api/core", () => ({
  remoteBoot: async () => true,
  demoLocal: () => false,
  listRows: async () => {
    if (state.fail) throw new Error("network down");
    return [];
  },
  mockReturn: () => undefined,
  q: (value: string) => `"${value}"`,
  result: (value: unknown) => value,
  rk: () => "rk",
  deriveAvatarCover: () => undefined,
  derivePhotoList: () => [],
}));

vi.mock("../../src/lib/mock", () => ({
  mockKits: [],
  mockModParts: [],
  mockShops: [],
  mockUsers: [],
}));

const { listModPartsPage, listModPartDesigners } = await import("../../src/lib/api/modparts/catalog");

describe("搜索严格接口", () => {
  it("listModPartsPage：strict 时把远程异常抛给调用方", async () => {
    state.fail = true;
    await expect(listModPartsPage({ keyword: "键盘", strict: true })).rejects.toThrow();
  });

  it("listModPartsPage：默认仍然吞错返回空页（离线演示契约不变）", async () => {
    state.fail = true;
    await expect(listModPartsPage({ keyword: "键盘" })).resolves.toMatchObject({ parts: [], totalItems: 0 });
  });

  it("listModPartsPage：strict + 真实空结果 → 正常返回空页而不是抛错", async () => {
    state.fail = false;
    await expect(listModPartsPage({ keyword: "没有结果", strict: true })).resolves.toMatchObject({
      parts: [],
      totalItems: 0,
    });
  });

  it("listModPartDesigners：strict 抛错，默认返回空数组", async () => {
    state.fail = true;
    await expect(listModPartDesigners(60, { strict: true })).rejects.toThrow();
    await expect(listModPartDesigners()).resolves.toEqual([]);
  });
});
