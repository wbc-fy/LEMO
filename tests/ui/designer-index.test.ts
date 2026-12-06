// @vitest-environment happy-dom
/**
 * 设计师索引的异步竞态（V3.1.6 P2 第五批；复审版）：
 *   - 渲染层归属校验：不属于当前 keyword/sort 的列表按"还没到"处理（不闪回）；
 *   - 换词 / 换排序：旧响应（成功与失败）都不得影响新查询；
 *   - 翻页用响应 page/totalPages 推进；失败不推进页码、保留已有结果；
 *   - 翻页失败只有一个重试入口，且重试读同一页；
 *   - 翻页期间换词：旧翻页 success / catch / finally 都不影响新查询；
 *   - 首屏错误与空结果互斥。
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listDesignersPage: vi.fn() }));

vi.mock("@/lib/api", () => ({
  listDesignersPage: mocks.listDesignersPage,
  DESIGNER_SORTS: [
    { key: "recommend", label: "推荐" },
    { key: "latest", label: "最新" },
    { key: "works", label: "作品数" },
  ],
}));

vi.mock("@/components/ui/SearchInput", () => ({
  default: ({ value, onChange }: { value: string; onChange: (next: string) => void }) =>
    createElement("input", {
      "data-testid": "designer-input",
      value,
      onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    }),
}));

vi.mock("@/components/ui/Button", () => ({
  default: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) =>
    createElement("button", { type: "button", onClick }, children),
}));

vi.mock("@/components/ui/States", () => ({
  EmptyState: ({ text }: { text: string }) => createElement("p", { "data-testid": "empty" }, text),
  SkeletonRows: () => createElement("div", { "data-testid": "skeleton" }),
}));

vi.mock("@/features/designers/DesignerEntryCard", () => ({
  default: ({ designer }: { designer: { id: string } }) => createElement("div", { "data-testid": "entry" }, designer.id),
}));

const DesignerIndex = (await import("../../src/features/designers/DesignerIndex")).default;

type DesignerRes = {
  designers: { id: string }[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
};

const res = (ids: string[], total = ids.length, page = 1, totalPages = 1): DesignerRes => ({
  designers: ids.map((id) => ({ id })),
  totalItems: total,
  totalPages,
  page,
  perPage: 20,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((r, j) => {
    resolve = r;
    reject = j;
  });
  return { promise, resolve, reject };
}

const routeKey = (keyword: string, sort: string) => `${keyword}|${sort}`;
const routes = new Map<string, DesignerRes | Promise<DesignerRes> | Error>();

const entries = () => screen.queryAllByTestId("entry").map((el) => el.textContent);

const flush = async (n = 8) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await Promise.resolve();
  });
};

async function typeKeyword(word: string) {
  fireEvent.change(screen.getByTestId("designer-input"), { target: { value: word } });
  await act(async () => {
    vi.advanceTimersByTime(320);
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  routes.clear();
  mocks.listDesignersPage.mockReset().mockImplementation((opts: { keyword?: string; sort?: string }) => {
    const route = routes.get(routeKey(opts.keyword ?? "", opts.sort ?? "recommend"));
    if (route instanceof Error) return Promise.reject(route);
    return Promise.resolve(route ?? res([]));
  });
});

afterEach(async () => {
  await act(async () => {
    vi.runOnlyPendingTimers();
    await Promise.resolve();
  });
  cleanup();
  vi.useRealTimers();
});

describe("DesignerIndex 异步竞态", () => {
  it("快速换词：旧响应不得覆盖新结果", async () => {
    const slowA = deferred<DesignerRes>();
    routes.set(routeKey("甲", "recommend"), slowA.promise);
    routes.set(routeKey("乙", "recommend"), res(["d_b"]));

    render(createElement(DesignerIndex) as ReactElement);
    await typeKeyword("甲");
    await typeKeyword("乙");
    await flush();
    expect(entries()).toEqual(["d_b"]);

    await act(async () => {
      slowA.resolve(res(["d_a"]));
      await Promise.resolve();
    });
    await flush();
    expect(entries()).toEqual(["d_b"]);
  });

  it("换排序：旧排序的响应（含失败）都不得写回", async () => {
    routes.set(routeKey("", "recommend"), res(["d_rec"]));
    const slowWorks = deferred<DesignerRes>();
    routes.set(routeKey("", "works"), slowWorks.promise);
    routes.set(routeKey("", "latest"), res(["d_latest"]));

    render(createElement(DesignerIndex) as ReactElement);
    await flush();
    expect(entries()).toEqual(["d_rec"]);

    await act(async () => {
      fireEvent.click(screen.getByText("作品数"));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByText("最新"));
      await Promise.resolve();
    });
    await flush();
    expect(entries()).toEqual(["d_latest"]);

    await act(async () => {
      slowWorks.reject(new Error("old sort failed"));
      await Promise.resolve();
    });
    await flush();
    expect(entries()).toEqual(["d_latest"]);
    expect(screen.queryByText("设计师加载失败，请重试。")).toBeNull();
  });

  it("翻页按响应 page 推进；失败不推进页码、只留一个重试入口且读同一页", async () => {
    routes.set(routeKey("", "recommend"), res(["d1"], 3, 1, 2));
    render(createElement(DesignerIndex) as ReactElement);
    await flush();
    expect(entries()).toEqual(["d1"]);

    const failMore = deferred<DesignerRes>();
    mocks.listDesignersPage.mockImplementationOnce(() => failMore.promise);
    await act(async () => {
      fireEvent.click(screen.getByText(/加载更多/));
      await Promise.resolve();
    });
    expect(screen.getByText("正在加载更多…")).not.toBeNull();
    await act(async () => {
      failMore.reject(new Error("page 2 failed"));
      await Promise.resolve();
    });
    await flush();
    expect(entries()).toEqual(["d1"]);
    /* 只保留一个重试入口：加载更多按钮不再出现 */
    expect(screen.queryByText(/加载更多/)).toBeNull();
    expect(screen.getAllByText("重试").length).toBe(1);

    const retryMore = deferred<DesignerRes>();
    mocks.listDesignersPage.mockImplementationOnce(() => retryMore.promise);
    await act(async () => {
      fireEvent.click(screen.getByText("重试"));
      await Promise.resolve();
    });
    await act(async () => {
      retryMore.resolve(res(["d2"], 3, 2, 2));
      await Promise.resolve();
    });
    await flush();
    expect(mocks.listDesignersPage.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2 });
    expect(entries()).toEqual(["d1", "d2"]);
  });

  it("翻页期间换词：旧翻页成功/失败/finally 都不影响新查询", async () => {
    routes.set(routeKey("旧", "recommend"), res(["d_old"], 3, 1, 2));
    render(createElement(DesignerIndex) as ReactElement);
    await typeKeyword("旧");
    await flush();
    expect(entries()).toEqual(["d_old"]);

    /* 翻页在途 */
    const slowPage = deferred<DesignerRes>();
    mocks.listDesignersPage.mockImplementationOnce(() => slowPage.promise);
    await act(async () => {
      fireEvent.click(screen.getByText(/加载更多/));
      await Promise.resolve();
    });
    expect(screen.getByText("正在加载更多…")).not.toBeNull();

    /* 换词：新词立刻出结果 */
    routes.set(routeKey("新", "recommend"), res(["d_new"], 1, 1, 1));
    await typeKeyword("新");
    await flush();
    expect(entries()).toEqual(["d_new"]);
    expect(screen.queryByText("正在加载更多…")).toBeNull();

    /* 旧翻页成功 → 丢弃 */
    await act(async () => {
      slowPage.resolve(res(["d_old_page2"], 3, 2, 2));
      await Promise.resolve();
    });
    await flush();
    expect(entries()).toEqual(["d_new"]);
    expect(screen.queryByText(/加载更多/)).toBeNull();

    /* 再来一轮：旧翻页失败 → 也不得把新查询打成错误 */
    const secondOld = deferred<DesignerRes>();
    routes.set(routeKey("新二", "recommend"), res(["d_new2"], 2, 1, 2));
    await typeKeyword("新二");
    await flush();
    mocks.listDesignersPage.mockImplementationOnce(() => secondOld.promise);
    await act(async () => {
      fireEvent.click(screen.getByText(/加载更多/));
      await Promise.resolve();
    });
    routes.set(routeKey("新三", "recommend"), res(["d_new3"], 1, 1, 1));
    await typeKeyword("新三");
    await flush();
    await act(async () => {
      secondOld.reject(new Error("old page failed"));
      await Promise.resolve();
    });
    await flush();
    expect(entries()).toEqual(["d_new3"]);
    expect(screen.queryByText("设计师加载失败，请重试。")).toBeNull();
    expect(screen.queryByText("加载失败，请重试。")).toBeNull();
  });

  it("空结果与首屏错误态互斥", async () => {
    routes.set(routeKey("空", "recommend"), res([]));
    render(createElement(DesignerIndex) as ReactElement);
    await typeKeyword("空");
    await flush();
    expect(screen.getByTestId("empty").textContent).toContain("没有匹配的设计师");

    routes.set(routeKey("坏", "recommend"), new Error("boom"));
    await typeKeyword("坏");
    await flush();
    expect(screen.queryByTestId("empty")).toBeNull();
    expect(screen.getByText("设计师加载失败，请重试。")).not.toBeNull();
  });
});
