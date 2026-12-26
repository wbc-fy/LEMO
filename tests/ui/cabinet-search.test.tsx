// @vitest-environment happy-dom
/**
 * 公开展柜分页 × 全局搜索的重置语义（R-10 后续，组件/hook 层负向回归）。
 *
 * 改造前失败：条件变化后 hook 不重新请求，`filteredModels` 只过滤 RSC 首屏那 24 条，
 * 搜索/筛选/排序对「尚未加载的第 2、3 页」完全无效；计数用的是「已加载条数」。
 * 改造后：条件变化 → 清空列表 + 分页重置为第 1 页 + 带同一组条件重新请求；
 * 「加载更多」沿用同一组条件；展示计数取服务端 totalItems。
 *
 * api 模块整体 mock（不发真请求），用 deferred 控制响应时序。
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getOwnedModelsPage: vi.fn(),
  getVirtualCollectiblesPage: vi.fn(),
  getCollectionSetsPage: vi.fn(),
  getBuildModels: vi.fn(),
  deleteOwnedModel: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  getOwnedModelsPage: api.getOwnedModelsPage,
  getVirtualCollectiblesPage: api.getVirtualCollectiblesPage,
  getCollectionSetsPage: api.getCollectionSetsPage,
  getBuildModels: api.getBuildModels,
  deleteOwnedModel: api.deleteOwnedModel,
}));

vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ show: vi.fn() }),
}));

import type { CollectionSet, OwnedModel, VirtualCollectible } from "@/lib/types";
import useCabinetData from "@/features/cabinet/useCabinetData";

/**
 * 空数组必须是**模块级常量**：hook 有「外部数据变化时同步」的 effect
 * （deps = 传入数组的引用），若每次 render 现场造 `[]`，任何 state 更新都会
 * 「设置新数组 → 重渲染 → 再设置」无限循环（测试里表现为点击即挂死）。
 * 生产侧 RSC/Loader 传的是稳定引用，不受影响。
 */
const NO_VIRTUAL: VirtualCollectible[] = [];
const NO_SETS: CollectionSet[] = [];

const owner = {
  id: "owner1",
  handle: "alice",
  name: "Alice",
  stats: { followers: 0, following: 0 },
} as never;

function model(id: string, modelName = `模型${id}`): OwnedModel {
  return {
    id,
    ownerId: "owner1",
    modelName,
    status: "display",
    cover: { gradient: ["#e6eaf0", "#f2f5f8"] },
    addedAt: "2026-01-01T00:00:00Z",
    boxes: 1,
  };
}

type Paging = { page: number; totalItems: number; totalPages: number; perPage: number; paged: boolean };

function page(items: OwnedModel[], p: Partial<Paging> = {}) {
  return {
    items,
    page: p.page ?? 1,
    perPage: p.perPage ?? 24,
    totalItems: p.totalItems ?? items.length,
    totalPages: p.totalPages ?? 1,
    paged: p.paged ?? true,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function Probe({
  paged,
  initialModels,
  initialPaging,
}: {
  paged: boolean;
  initialModels: OwnedModel[];
  initialPaging?: Record<string, Paging>;
}) {
  const data = useCabinetData({
    mode: "public",
    owner,
    initialModels,
    initialVirtual: NO_VIRTUAL,
    initialSets: NO_SETS,
    initialPaging: initialPaging as never,
  });
  return createElement(
    "div",
    null,
    createElement("span", { "data-testid": "ids" }, data.filteredModels.map((m) => m.id).join(",")),
    createElement("span", { "data-testid": "total" }, String(data.modelsTotal)),
    createElement("span", { "data-testid": "totalboxes" }, String(data.totalBoxes)),
    createElement("span", { "data-testid": "refreshing" }, String(data.refreshing ?? false)),
    createElement("button", { type: "button", onClick: () => data.setQuery("键盘") }, "search"),
    createElement("button", { type: "button", onClick: () => data.setQuery("") }, "clear"),
    createElement("button", { type: "button", onClick: () => data.setFilters({ statuses: ["done"], brands: [], tags: [] }) }, "filter"),
    data.queryFailed && createElement("button", { type: "button", onClick: data.retryQuery }, "retry"),
    createElement("button", { type: "button", onClick: () => void data.loadMore("models") }, "more")
  );
}

/** 推进防抖窗口并让 microtask 队列排空 */
async function settle(ms = 260) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
}

const ids = () => screen.getByTestId("ids").textContent;
const total = () => screen.getByTestId("total").textContent;

beforeEach(() => {
  vi.useFakeTimers();
  api.getOwnedModelsPage.mockReset().mockResolvedValue(page([]));
  api.getVirtualCollectiblesPage.mockReset().mockResolvedValue(page([]));
  api.getCollectionSetsPage.mockReset().mockResolvedValue(page([]));
  api.getBuildModels.mockReset().mockResolvedValue([]);
  api.deleteOwnedModel.mockReset().mockResolvedValue({ ok: true });
});

afterEach(async () => {
  await act(async () => {
    vi.runOnlyPendingTimers();
    await Promise.resolve();
  });
  cleanup();
  vi.useRealTimers();
});

it("过滤请求失败后原条件可重试，续页失败保留列表与页码", async () => {
  render(createElement(Probe, {
    paged: true, initialModels: [model("m1")],
    initialPaging: { models: { page: 1, totalItems: 42, totalPages: 2, perPage: 24, paged: true } },
  }));
  api.getOwnedModelsPage.mockRejectedValueOnce(Error("503"))
    .mockResolvedValueOnce(page([model("a")], { totalPages: 2, totalItems: 27 }))
    .mockRejectedValueOnce(Error("该页暂时不可用"))
    .mockResolvedValueOnce(page([model("b")], { page: 2, totalPages: 2, totalItems: 27 }));
  fireEvent.click(screen.getByText("search"));
  await settle();
  fireEvent.click(screen.getByText("retry"));
  await settle();
  expect(ids()).toBe("a");
  expect(screen.queryByText("retry")).toBeNull();
  fireEvent.click(screen.getByText("more"));
  await settle();
  expect(ids()).toBe("a");
  expect(total()).toBe("27");
  fireEvent.click(screen.getByText("more"));
  await settle();
  expect(ids()).toBe("a,b");
  expect(api.getOwnedModelsPage.mock.calls.map(args => args[1])).toEqual([1, 1, 2, 2]);
  expect(api.getOwnedModelsPage.mock.calls.every(args => args[3].q === "键盘")).toBe(true);
});

describe("公开展柜分页：计数语义", () => {
  it("展示计数用服务端 totalItems，不是已加载条数", async () => {
    render(
      createElement(Probe, {
        paged: true,
        initialModels: [model("m1"), model("m2")],
        initialPaging: { models: { page: 1, totalItems: 57, totalPages: 3, perPage: 24, paged: true } },
      })
    );
    await settle(0);
    expect(ids()).toBe("m1,m2");
    expect(total()).toBe("57");
    expect(screen.getByTestId("totalboxes").textContent).toBe("57");
    expect(api.getOwnedModelsPage).not.toHaveBeenCalled(); // 默认条件 = RSC 首屏，不白打一轮
  });
});

describe("公开展柜分页：条件变化 → 重置到第 1 页并重跑", () => {
  it("搜索：防抖 250ms 后带 q 请求第 1 页，旧页列表先清空", async () => {
    const pending = deferred<ReturnType<typeof page>>();
    api.getOwnedModelsPage.mockImplementationOnce(() => pending.promise);
    const view = render(
      createElement(Probe, {
        paged: true,
        initialModels: [model("m1"), model("m2")],
        initialPaging: { models: { page: 2, totalItems: 57, totalPages: 3, perPage: 24, paged: true } },
      })
    );
    view.rerender(
      createElement(Probe, {
        paged: true,
        initialModels: [model("m1"), model("m2")],
        initialPaging: { models: { page: 2, totalItems: 57, totalPages: 3, perPage: 24, paged: true } },
      })
    );

    await act(async () => {
      fireEvent.click(screen.getByText("search"));
      await Promise.resolve();
    });
    /* 防抖窗口内不请求：击键还没收敛 */
    expect(api.getOwnedModelsPage).not.toHaveBeenCalled();

    await settle(250);
    /* 条件变化立即清空旧页（旧条件下第 2 页的结果对新条件不再成立） */
    expect(ids()).toBe("");
    expect(screen.getByTestId("refreshing").textContent).toBe("true");
    expect(api.getOwnedModelsPage).toHaveBeenCalledTimes(1);
    const [ownerId, pageNo, perPage, conditions] = api.getOwnedModelsPage.mock.calls[0] as [
      string,
      number,
      number,
      Record<string, unknown>,
    ];
    expect(ownerId).toBe("owner1");
    expect(pageNo).toBe(1); // 分页重置
    expect(perPage).toBe(24);
    expect(conditions).toMatchObject({ q: "键盘", statuses: [], sortKey: "addedAt", sortDir: "desc" });

    await act(async () => {
      pending.resolve(page([model("hit", "键盘")], { totalItems: 1, totalPages: 1 }));
      await Promise.resolve();
    });
    await settle(0);
    expect(ids()).toBe("hit");
    expect(total()).toBe("1");
    expect(screen.getByTestId("refreshing").textContent).toBe("false");
  });

  it("「加载更多」沿用与首页完全相同的搜索/筛选/排序条件", async () => {
    api.getOwnedModelsPage
      .mockResolvedValueOnce(page([model("p1")], { page: 1, totalItems: 3, totalPages: 2 }))
      .mockResolvedValueOnce(page([model("p2")], { page: 2, totalItems: 3, totalPages: 2 }));

    render(createElement(Probe, { paged: true, initialModels: [model("m0")], initialPaging: { models: { page: 1, totalItems: 1, totalPages: 1, perPage: 24, paged: true } } }));
    await act(async () => {
      fireEvent.click(screen.getByText("search"));
      await Promise.resolve();
    });
    await settle(250);
    expect(ids()).toBe("p1");

    await act(async () => {
      fireEvent.click(screen.getByText("more"));
      await Promise.resolve();
    });
    await settle(0);
    const calls = api.getOwnedModelsPage.mock.calls as [string, number, number, Record<string, unknown>][];
    expect(calls).toHaveLength(2);
    expect(calls[0][1]).toBe(1);
    expect(calls[1][1]).toBe(2);
    expect(calls[1][3]).toEqual(calls[0][3]); // 同一组条件
    expect(calls[1][3]).toMatchObject({ q: "键盘" });
    expect(ids()).toBe("p1,p2");
  });

  it("清空搜索词：带空 q 重新请求第 1 页（不残留旧关键词）", async () => {
    api.getOwnedModelsPage.mockResolvedValue(page([model("all")], { totalItems: 1 }));
    render(createElement(Probe, { paged: true, initialModels: [], initialPaging: { models: { page: 1, totalItems: 0, totalPages: 1, perPage: 24, paged: true } } }));
    await act(async () => {
      fireEvent.click(screen.getByText("search"));
      await Promise.resolve();
    });
    await settle(250);
    await act(async () => {
      fireEvent.click(screen.getByText("clear"));
      await Promise.resolve();
    });
    await settle(250);
    const last = api.getOwnedModelsPage.mock.calls.at(-1) as [string, number, number, Record<string, unknown>];
    expect(last[1]).toBe(1);
    expect(last[3]).toMatchObject({ q: "" });
    expect(ids()).toBe("all");
  });

  it("状态筛选不经防抖，立即带 status 请求第 1 页", async () => {
    api.getOwnedModelsPage.mockResolvedValue(page([model("done1")], { totalItems: 1 }));
    render(createElement(Probe, { paged: true, initialModels: [model("m1")], initialPaging: { models: { page: 1, totalItems: 1, totalPages: 1, perPage: 24, paged: true } } }));
    await act(async () => {
      fireEvent.click(screen.getByText("filter"));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    const call = api.getOwnedModelsPage.mock.calls.at(-1) as [string, number, number, Record<string, unknown>];
    expect(call[1]).toBe(1);
    expect(call[3]).toMatchObject({ statuses: ["done"], q: "" });
    expect(ids()).toBe("done1");
  });

  it("快速换词：先发的旧响应不得覆盖最新条件的结果", async () => {
    const slow = deferred<ReturnType<typeof page>>();
    api.getOwnedModelsPage.mockImplementationOnce(() => slow.promise); // 第一次搜索（旧词）
    render(createElement(Probe, { paged: true, initialModels: [model("m0")], initialPaging: { models: { page: 1, totalItems: 1, totalPages: 1, perPage: 24, paged: true } } }));

    await act(async () => {
      fireEvent.click(screen.getByText("search"));
      await Promise.resolve();
    });
    await settle(250); // 旧词在途
    api.getOwnedModelsPage.mockResolvedValueOnce(page([model("fresh")], { totalItems: 1 }));
    await act(async () => {
      fireEvent.click(screen.getByText("clear")); // 条件再变：空词
      await Promise.resolve();
    });
    await settle(250);
    expect(ids()).toBe("fresh");

    await act(async () => {
      slow.resolve(page([model("stale")], { totalItems: 99 }));
      await Promise.resolve();
    });
    await settle(0);
    expect(ids()).toBe("fresh");
    expect(total()).toBe("1");
  });
});

describe("公开展柜分页：离线/本地演示保持全量本地筛选", () => {
  it("paged=false 时搜索走客户端过滤，不发服务端请求", async () => {
    render(
      createElement(Probe, {
        paged: false,
        initialModels: [model("m1", "机械键盘"), model("m2", "光学鼠标")],
        initialPaging: { models: { page: 1, totalItems: 2, totalPages: 1, perPage: 2, paged: false } },
      })
    );
    await act(async () => {
      fireEvent.click(screen.getByText("search"));
      await Promise.resolve();
    });
    await settle(250);
    expect(api.getOwnedModelsPage).not.toHaveBeenCalled();
    expect(ids()).toBe("m1"); // 「键盘」命中第一件
    expect(total()).toBe("2");
  });
});
