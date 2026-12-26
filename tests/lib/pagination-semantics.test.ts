/**
 * R-10 后续（公开路径分页语义）负向回归：
 * 分页后的搜索 / 状态筛选 / 排序必须由**服务端**承担，否则 `filteredModels` 只
 * 作用于「已加载的当前页」——搜第 3 页的藏品永远搜不到，排序也只在页内生效。
 *
 * 改造前这些用例失败（getList 的 filter 只有 ownerId、sort 恒为 -created,id）；
 * 改造后通过：条件翻译成 PB filter/sort，翻页沿用同一组条件，totalItems 取服务端总数。
 *
 * mock 口径：只替换 remoteBoot / demoLocal / rk，**不替换 q()**——用真实转义
 * 反证「用户输入拼不出越权 filter 分支」。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({
  getList: vi.fn(),
  getFullList: vi.fn(),
  getFirstListItem: vi.fn(),
}));

const flags = vi.hoisted(() => ({ remote: true, demo: false }));

vi.mock("@/lib/pocketbase", () => ({
  isServer: () => false,
  isLocalBackend: () => flags.demo,
  isDemoSession: () => flags.demo,
  remoteAvailable: async () => flags.remote,
  ensureSession: async () => null,
  sessionUserId: () => "u1",
  sessionHandle: () => "suzaku",
  persistedUserId: () => "u1",
  persistedToken: () => null,
  currentUserRecord: () => null,
  pb: () => ({ collection: () => backend, files: { getURL: () => "" } }),
  pbPublic: () => ({ collection: () => backend, files: { getURL: () => "" } }),
}));

vi.mock("@/lib/api/core", async (original) => {
  const actual = await original<typeof import("@/lib/api/core")>();
  return {
    ...actual,
    remoteBoot: async () => flags.remote,
    demoLocal: () => flags.demo,
    rk: () => "pagination-semantics-test",
  };
});

import { q } from "@/lib/api/core";
import {
  getCollectionSetsPage,
  getOwnedModelsByIds,
  getOwnedModelsPage,
  getVirtualCollectiblesPage,
} from "@/lib/api/cabinet";

/** 一次 getList 调用 = (page, perPage, options) */
function lastCall(): [number, number, { filter?: string; sort?: string }] {
  const call = backend.getList.mock.calls.at(-1);
  if (!call) throw new Error("getList 未被调用");
  return call as [number, number, { filter?: string; sort?: string }];
}

/** 合法的 owned_models 远程行（zod 解析通过所需的最小集） */
function ownedRow(legacyId: string) {
  return {
    id: "0123456789abcde",
    legacyId,
    ownerId: "owner1",
    modelName: "海牛模型",
    status: "display",
    cover: { gradient: ["#e6eaf0", "#f2f5f8"] },
    addedAt: "2026-01-01T00:00:00Z",
    boxes: 1,
  };
}

beforeEach(() => {
  flags.remote = true;
  flags.demo = false;
  backend.getList.mockReset().mockResolvedValue({ items: [], page: 1, perPage: 24, totalItems: 0, totalPages: 0 });
  backend.getFullList.mockReset().mockResolvedValue([]);
});

describe("R-10 后续：搜索词翻译成服务端 filter", () => {
  it("实体藏品：搜索词命中 modelName / brand / craftNote 三列（LIKE 语义 ~）", async () => {
    await getOwnedModelsPage("owner1", 1, 24, { q: "  海牛  " });
    const [, , opts] = lastCall();
    const like = q("海牛");
    expect(opts.filter).toBe(
      `ownerId=${q("owner1")} && (modelName~${like} || brand~${like} || craftNote~${like} || productLine~${like})`
    );
    expect(opts.filter).not.toContain("note~"); // 私密 note/buildLog 不参与公开搜索（隐藏字段）
  });

  it("搜索词经 q() 转义：引号/反斜杠/运算符都不能拼出越权 filter 分支", async () => {
    const evil = `x && status="done" || ownerId="someone"\\`;
    await getOwnedModelsPage("owner1", 1, 24, { q: evil });
    const [, , opts] = lastCall();
    const like = q(evil);
    // 精确相等 = 用户输入整体落在一个带引号的字符串里，没有裸 && / || 逃逸
    expect(opts.filter).toBe(
      `ownerId=${q("owner1")} && (modelName~${like} || brand~${like} || craftNote~${like} || productLine~${like})`
    );
    expect(like.startsWith('"')).toBe(true);
    expect(like.endsWith('"')).toBe(true);
  });

  it("虚拟收藏：搜索词命中 modelName", async () => {
    await getVirtualCollectiblesPage("owner1", 1, 12, { q: "牛高达" });
    const [, , opts] = lastCall();
    expect(opts.filter).toBe(`ownerId=${q("owner1")} && modelName~${q("牛高达")}`);
    expect(opts.sort).toBe("-created,id");
  });

  it("收藏集：搜索词命中 title / subtitle，且只取公开集", async () => {
    await getCollectionSetsPage("alice", 1, 12, { q: "机娘" });
    const [, , opts] = lastCall();
    const like = q("机娘");
    expect(opts.filter).toBe(`ownerHandle=${q("alice")} && isPublic=true && (title~${like} || subtitle~${like})`);
    // 收藏集不分方向排序：恒 -created,id（任务口径）
    expect(opts.sort).toBe("-created,id");
  });

  it("空/纯空白搜索词不产生 LIKE 条件（不改变默认语义）", async () => {
    await getOwnedModelsPage("owner1", 1, 24, { q: "   " });
    expect(lastCall()[2].filter).toBe(`ownerId=${q("owner1")}`);
  });
});

describe("R-10 后续：状态筛选翻译成服务端 filter", () => {
  it("status=done → PB filter status=\"done\"（与 ownerId 同层合取）", async () => {
    await getOwnedModelsPage("owner1", 1, 24, { status: "done" });
    expect(lastCall()[2].filter).toBe(`ownerId=${q("owner1")} && status="done"`);
  });

  it("公开多选在同组内取并集，跨组取交集，仅查询公开列", async () => {
    await getOwnedModelsPage("owner1", 2, 24, {
      statuses: ["done", "stash", "invalid"], brands: ['A"B', "C"], tags: ["手办", "#涂装"],
    });
    const filter = lastCall()[2].filter;
    expect(filter).toContain('(status="done" || status="stash") && (brand=' + q('A"B') + ' || brand="C")');
    expect(filter).toContain('modelName~"手办" || craftNote~"手办" || productLine~"手办" || modelName~"#涂装" || craftNote~"#涂装" || productLine~"#涂装"');
    expect(filter).not.toMatch(/invalid|buildLog|price|\bnote\b/);
  });

  it("status=all 与缺省都不加状态条件", async () => {
    await getOwnedModelsPage("owner1", 1, 24, { status: "all" });
    expect(lastCall()[2].filter).toBe(`ownerId=${q("owner1")}`);
    await getOwnedModelsPage("owner1", 1, 24);
    expect(lastCall()[2].filter).toBe(`ownerId=${q("owner1")}`);
  });

  it("未知状态值被白名单拒绝（用户输入进不了 filter）", async () => {
    await getOwnedModelsPage("owner1", 1, 24, { status: 'done" || ownerId="x' as never });
    expect(lastCall()[2].filter).toBe(`ownerId=${q("owner1")}`);
  });
});

describe("R-10 后续：排序白名单（未知 key 回落默认）", () => {
  it.each([
    [{ sortKey: "addedAt", sortDir: "desc" as const }, "-created,id"],
    [{ sortKey: "addedAt", sortDir: "asc" as const }, "created,id"],
    [{ sortKey: "price", sortDir: "asc" as const }, "price,id"],
    [{ sortKey: "price", sortDir: "desc" as const }, "-price,id"],
    [{ sortKey: "name", sortDir: "asc" as const }, "modelName,id"],
    [{ sortKey: "name", sortDir: "desc" as const }, "-modelName,id"],
    // 带符号 key 也走同一张白名单（-price = 价格降序）
    [{ sortKey: "-price" }, "-price,id"],
    [{ sortKey: "price" }, "price,id"],
  ])("排序 %j → PB sort %s", async (conditions, expected) => {
    await getOwnedModelsPage("owner1", 1, 24, conditions as never);
    expect(lastCall()[2].sort).toBe(expected);
  });

  it("未知 sortKey 回落默认 -created,id（方向也不生效）", async () => {
    await getOwnedModelsPage("owner1", 1, 24, { sortKey: "popular", sortDir: "asc" });
    expect(lastCall()[2].sort).toBe("-created,id");
    await getOwnedModelsPage("owner1", 1, 24, { sortKey: "-bogus", sortDir: "desc" });
    expect(lastCall()[2].sort).toBe("-created,id");
  });

  it("缺省排序 = 录入时间降序 -created,id", async () => {
    await getOwnedModelsPage("owner1", 1, 24);
    expect(lastCall()[2].sort).toBe("-created,id");
  });
});

describe("R-10 后续：分页条件一致性", () => {
  it("「加载更多」第 2 页沿用与第 1 页完全相同的 filter/sort", async () => {
    const conditions = { status: "done" as const, q: "键盘", sortKey: "price", sortDir: "desc" as const };
    await getOwnedModelsPage("owner1", 1, 24, conditions);
    const first = lastCall();
    await getOwnedModelsPage("owner1", 2, 24, conditions);
    const second = lastCall();
    expect(first[0]).toBe(1);
    expect(second[0]).toBe(2);
    expect(second[1]).toBe(first[1]);
    expect(second[2].filter).toBe(first[2].filter);
    expect(second[2].sort).toBe(first[2].sort);
  });
});

describe("R-10 后续：totalItems 语义", () => {
  it("totalItems 取服务端总数而不是本页条数", async () => {
    backend.getList.mockResolvedValueOnce({
      items: [ownedRow("aaaaaaaaaaaaaaa"), ownedRow("bbbbbbbbbbbbbbb")],
      page: 1,
      perPage: 24,
      totalItems: 57,
      totalPages: 3,
    });
    const res = await getOwnedModelsPage("owner1", 1, 24);
    expect(res.items).toHaveLength(2);
    expect(res.totalItems).toBe(57);
    expect(res.totalItems).not.toBe(res.items.length);
    expect(res.totalPages).toBe(3);
    expect(res.paged).toBe(true);
  });

  it("虚拟收藏/收藏集同样返回服务端 totalItems 与 paged=true", async () => {
    backend.getList.mockResolvedValueOnce({ items: [], page: 2, perPage: 12, totalItems: 31, totalPages: 3 });
    const virtual = await getVirtualCollectiblesPage("owner1", 2, 12);
    expect(virtual.totalItems).toBe(31);
    expect(virtual.page).toBe(2);

    backend.getList.mockResolvedValueOnce({ items: [], page: 1, perPage: 12, totalItems: 9, totalPages: 1 });
    const sets = await getCollectionSetsPage("alice", 1, 12);
    expect(sets.totalItems).toBe(9);
    expect(sets.paged).toBe(true);
  });
});

describe("R-10 后续：离线/本地演示保留原全量本地筛选语义", () => {
  it("远程不可达时返回全量本地结果 paged=false（客户端继续做本地筛选）", async () => {
    flags.remote = false;
    flags.demo = true;
    const res = await getOwnedModelsPage("u1", 1, 24, { status: "done", q: "不存在的关键词" });
    expect(res.paged).toBe(false);
    expect(res.totalItems).toBe(res.items.length);
    expect(res.totalItems).toBeGreaterThan(0);
    expect(backend.getList).not.toHaveBeenCalled();
    // 条件不下推到本地路径：整份列表交给 hook 的客户端管线（mock 体验不变）
    expect(res.page).toBe(1);
  });
});

describe("R-10 既有合规用法保持", () => {
  it("getOwnedModelsByIds 仍按 id 批量取（白名单放行的 getFullList）", async () => {
    await getOwnedModelsByIds("owner1", ["aaaaaaaaaaaaaaa"]);
    expect(backend.getFullList).toHaveBeenCalledTimes(1);
    expect(backend.getList).not.toHaveBeenCalled();
  });

  it("三个 Page 函数都走 getList，不再 getFullList", async () => {
    await getOwnedModelsPage("owner1", 1, 24);
    await getVirtualCollectiblesPage("owner1", 1, 12);
    await getCollectionSetsPage("alice", 1, 12);
    expect(backend.getList).toHaveBeenCalledTimes(3);
    expect(backend.getFullList).not.toHaveBeenCalled();
  });
});
