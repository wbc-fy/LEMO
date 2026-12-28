import { describe, expect, it, vi } from "vitest";

/**
 * 搜索严格接口（V3.1.5 P2 第四批；二次复审版）：
 * - 远程请求异常时 strict=true 必须抛出（区分"失败"与"空结果"）；
 * - **remoteBoot=false 时**：主动 mock / 本地演示仍回落 mock；真实网络故障必须抛出；
 * - 默认（strict=false）保持既有"吞错返回空"的契约。
 */
const state = vi.hoisted(() => ({
  fail: true,
  remote: true,
  intentional: false,
  /* designers 聚合路由的独立开关：null=成功，Error=失败，对象=返回该结果 */
  sendResult: null as null | Error | Record<string, unknown>,
}));

vi.mock("../../src/lib/pocketbase", () => ({
  pb: () => ({
    send: async () => {
      if (state.sendResult instanceof Error) throw state.sendResult;
      if (state.sendResult) return state.sendResult;
      return { designers: [], totalItems: 0, totalPages: 1, page: 1, perPage: 20 };
    },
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

vi.mock("../../src/lib/api/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/api/core")>();
  return {
    ...actual,
    remoteBoot: async () => state.remote,
    demoLocal: () => state.intentional,
    isIntentionalMock: () => state.intentional,
    listRows: async () => {
      if (state.fail) throw new Error("network down");
      return [];
    },
  };
});

/* 2026-12-07 首屏性能批：`@/lib/mock` 总入口改成了按子模块引用（首页 bundle 只
   需要 users/posts 的种子，不能把整套 mock 拉进去）。本测试的桩同步改到子模块，
   覆盖同一组符号与语义。 */
vi.mock("../../src/lib/mock/modparts", () => ({
  mockKits: [],
  mockModParts: [],
  mockShops: [],
}));
vi.mock("../../src/lib/mock/users", () => ({
  mockUsers: [],
  findUserById: () => null,
  findUserByHandle: () => null,
  CURRENT_USER_ID: "u1",
}));
vi.mock("../../src/lib/mock/posts", () => ({
  mockPosts: [],
  mockAdSlots: [],
  findPostById: () => null,
}));

const { listModPartsPage, listModPartDesigners, listDesignersPage } = await import(
  "../../src/lib/api/modparts/catalog"
);
const { searchUsersPage } = await import("../../src/lib/api/modparts/userSearch");
const { searchPostsPaged } = await import("../../src/lib/api/posts/queries");

const reset = (over: Partial<typeof state> = {}) => {
  state.fail = true;
  state.remote = true;
  state.intentional = false;
  Object.assign(state, over);
};

describe("搜索严格接口", () => {
  it("listModPartsPage：strict 时把远程异常抛给调用方", async () => {
    reset({ fail: true, remote: true });
    await expect(listModPartsPage({ keyword: "键盘", strict: true })).rejects.toThrow();
  });

  it("listModPartsPage：默认仍然吞错返回空页（离线演示契约不变）", async () => {
    reset({ fail: true, remote: true });
    await expect(listModPartsPage({ keyword: "键盘" })).resolves.toMatchObject({ parts: [], totalItems: 0 });
  });

  it("listModPartsPage：strict + 真实空结果 → 正常返回空页而不是抛错", async () => {
    reset({ fail: false, remote: true });
    await expect(listModPartsPage({ keyword: "没有结果", strict: true })).resolves.toMatchObject({
      parts: [],
      totalItems: 0,
    });
  });

  it("listModPartDesigners：strict 抛错，默认返回空数组", async () => {
    /* 设计师现在走聚合路由（pb.send），异常由聚合请求体现 */
    reset({ fail: true, remote: true });
    state.sendResult = new Error("聚合接口 500");
    await expect(listModPartDesigners(60, { strict: true })).rejects.toThrow();
    reset({ fail: true, remote: true });
    state.sendResult = new Error("聚合接口 500");
    await expect(listModPartDesigners()).resolves.toEqual([]);
  });

  it("远程启动失败（remoteBoot=false 且非主动 mock）：strict 一律抛出", async () => {
    reset({ remote: false, intentional: false });
    await expect(listModPartsPage({ keyword: "键盘", strict: true })).rejects.toThrow("暂不可达");
    await expect(listModPartDesigners(60, { strict: true })).rejects.toThrow("暂不可达");
    await expect(searchPostsPaged({ keyword: "键盘", strict: true })).rejects.toThrow("暂不可达");
  });

  it("主动 mock / 本地演示（remoteBoot=false 但 intentional）：strict 仍回落到 mock", async () => {
    reset({ remote: false, intentional: true });
    await expect(listModPartsPage({ keyword: "键盘", strict: true })).resolves.toMatchObject({ parts: [] });
    await expect(listModPartDesigners(60, { strict: true })).resolves.toEqual([]);
    await expect(searchPostsPaged({ keyword: "键盘", strict: true })).resolves.toMatchObject({ posts: [] });
  });

  it("非 strict 的远程启动失败保持旧契约（空结果，不抛错）", async () => {
    reset({ remote: false, intentional: false });
    await expect(listModPartsPage({ keyword: "键盘" })).resolves.toMatchObject({ parts: [] });
    await expect(listModPartDesigners()).resolves.toEqual([]);
    await expect(searchPostsPaged({ keyword: "键盘" })).resolves.toMatchObject({ posts: [] });
  });
});

describe("设计师聚合接口的严格契约（模拟 pb.send）", () => {
  it("成功：按服务端返回映射设计师与代表作", async () => {
    reset({ remote: true });
    state.sendResult = {
      designers: [
        {
          id: "u1",
          worksCount: 5,
          lastWorkAt: "2026-12-01 00:00:00.000Z",
          name: "甲",
          official: true,
          user: { id: "u1", handle: "jia", name: "甲", bio: "", avatar: "", avatarStyle: null, official: true },
          works: [],
        },
      ],
      totalItems: 1,
      totalPages: 1,
      page: 1,
      perPage: 20,
    };
    const page = await listDesignersPage({ page: 1, perPage: 20, keyword: "甲", sort: "works", strict: true });
    expect(page.totalItems).toBe(1);
    expect(page.designers[0]).toMatchObject({ id: "u1", handle: "jia", worksCount: 5, official: true });
  });

  it("失败：strict 抛出，默认返回空页（不伪造 200）", async () => {
    reset({ remote: true });
    state.sendResult = new Error("聚合接口 500");
    await expect(listDesignersPage({ strict: true })).rejects.toThrow();
    reset({ remote: true });
    state.sendResult = new Error("聚合接口 500");
    await expect(listDesignersPage()).resolves.toMatchObject({ designers: [], totalItems: 0 });
  });

  it("空结果：strict 正常返回空页而不是抛错", async () => {
    reset({ remote: true });
    state.sendResult = { designers: [], totalItems: 0, totalPages: 1, page: 1, perPage: 20 };
    await expect(listDesignersPage({ keyword: "没有", strict: true })).resolves.toMatchObject({
      designers: [],
      totalItems: 0,
    });
  });

  it("listModPartDesigners 也走同一聚合接口（strict 失败抛出）", async () => {
    reset({ remote: true });
    state.sendResult = new Error("聚合接口 500");
    await expect(listModPartDesigners(60, { strict: true })).rejects.toThrow();
  });
});

describe("用户搜索聚合接口的严格契约（模拟 pb.send）", () => {
  it("空词直接返回空页，异常响应不可当成无结果", async () => {
    reset({ remote: true });
    state.sendResult = { users: [{ id: "a", user: { id: "b" } }] };
    await expect(searchUsersPage({ keyword: "  ", strict: true })).resolves.toMatchObject({ users: [] });
    await expect(searchUsersPage({ keyword: "甲", strict: true })).rejects.toThrow("用户搜索响应无效");
  });

  it("成功：带回认证码与代表作", async () => {
    reset({ remote: true });
    state.sendResult = {
      users: [
        {
          id: "u1",
          worksCount: 2,
          lastWorkAt: "2026-12-01 00:00:00.000Z",
          name: "甲",
          official: false,
          certified: true,
          codes: ["certified", "community"],
          user: { id: "u1", handle: "jia", name: "甲", bio: "", avatar: "", avatarStyle: null, official: false },
          works: [],
        },
      ],
      totalItems: 1,
      totalPages: 1,
      page: 1,
      perPage: 20,
    };
    const page = await searchUsersPage({ page: 1, perPage: 20, keyword: "甲", sort: "recommend", strict: true });
    expect(page.totalItems).toBe(1);
    expect(page.users[0]).toMatchObject({ id: "u1", handle: "jia", worksCount: 2, codes: ["certified", "community"] });
  });

  it("certified 列是权威位：codes 缺 certified 时补上", async () => {
    reset({ remote: true });
    state.sendResult = {
      users: [
        {
          id: "u1",
          worksCount: 0,
          lastWorkAt: "",
          name: "甲",
          official: false,
          certified: true,
          codes: ["community"],
          user: { id: "u1", handle: "jia", name: "甲" },
          works: [],
        },
      ],
      totalItems: 1,
      totalPages: 1,
      page: 1,
      perPage: 20,
    };
    const page = await searchUsersPage({ keyword: "甲", strict: true });
    expect(page.users[0].codes).toEqual(["certified", "community"]);
  });

  it("失败：strict 抛出，默认返回空页（不伪造 200）", async () => {
    reset({ remote: true });
    state.sendResult = new Error("用户聚合 500");
    await expect(searchUsersPage({ keyword: "甲", strict: true })).rejects.toThrow();
    reset({ remote: true });
    state.sendResult = new Error("用户聚合 500");
    await expect(searchUsersPage({ keyword: "甲" })).resolves.toMatchObject({ users: [], totalItems: 0 });
  });

  it("空结果：strict 正常返回空页而不是抛错", async () => {
    reset({ remote: true });
    state.sendResult = { users: [], totalItems: 0, totalPages: 1, page: 1, perPage: 20 };
    await expect(searchUsersPage({ keyword: "没有", strict: true })).resolves.toMatchObject({
      users: [],
      totalItems: 0,
    });
  });

  it("远程启动失败（remoteBoot=false 且非主动 mock）：strict 抛出", async () => {
    reset({ remote: false, intentional: false });
    await expect(searchUsersPage({ keyword: "甲", strict: true })).rejects.toThrow("暂不可达");
  });
});
