// @vitest-environment happy-dom
/**
 * 全局搜索的异步生命周期（V3.1.5 P2 第四批）：
 *   - 清空搜索词后旧请求不得恢复结果；
 *   - 快速切换关键词时旧响应不得覆盖最新结果；
 *   - 设计师代表作的 Promise.all 失败不产生未处理拒绝、也不打挂设计师结果；
 *   - 加载中 / 空结果 / 网络异常三态互斥；
 *   - 翻页与搜索条件隔离（换词后旧的「加载更多」响应被丢弃）。
 *
 * 注：请求按 keyword 路由（注册表），不依赖调用顺序——异步用例里"上一用例的迟到
 * 响应"不会吃掉本用例的 Once 实现，测试彼此独立。
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listModPartsPage: vi.fn(),
  searchPostsPaged: vi.fn(),
  listModPartDesigners: vi.fn(),
  remember: vi.fn(),
  clearHistory: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  listModPartsPage: mocks.listModPartsPage,
  searchPostsPaged: mocks.searchPostsPaged,
  listModPartDesigners: mocks.listModPartDesigners,
}));

vi.mock("@/features/search/useSearchHistory", () => ({
  useSearchHistory: () => ({ history: [], remember: mocks.remember, clear: mocks.clearHistory }),
}));

vi.mock("@/components/ui/TopBar", () => ({
  default: ({ children }: { children?: React.ReactNode }) => createElement("div", null, children),
}));

vi.mock("@/components/ui/SearchInput", () => ({
  default: ({ value, onChange }: { value: string; onChange: (next: string) => void }) =>
    createElement("input", {
      "data-testid": "search-input",
      value,
      onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    }),
}));

vi.mock("@/features/search/SearchTabs", () => ({
  default: () => createElement("div", { "data-testid": "tabs" }),
}));

vi.mock("@/features/search/SearchResults", () => ({
  default: (props: {
    query: string;
    parts: { items: { id: string }[]; loading: boolean; loadingMore: boolean; error: boolean; total: number };
    notes: { items: { id: string }[]; loading: boolean; loadingMore: boolean; error: boolean; total: number };
    designers: { items: { id: string }[]; loading: boolean; error: boolean };
    onLoadMoreParts: () => void;
    onLoadMoreNotes: () => void;
    onClear: () => void;
    onRetry: () => void;
  }) =>
    createElement(
      "div",
      null,
      createElement("span", { "data-testid": "query" }, props.query),
      createElement("span", { "data-testid": "parts-ids" }, props.parts.items.map((p) => p.id).join(",")),
      createElement("span", { "data-testid": "notes-ids" }, props.notes.items.map((p) => p.id).join(",")),
      createElement(
        "span",
        { "data-testid": "states" },
        JSON.stringify({
          parts: {
            loading: props.parts.loading,
            loadingMore: props.parts.loadingMore,
            error: props.parts.error,
            total: props.parts.total,
          },
          notes: {
            loading: props.notes.loading,
            loadingMore: props.notes.loadingMore,
            error: props.notes.error,
            total: props.notes.total,
          },
          designers: { loading: props.designers.loading, error: props.designers.error, count: props.designers.items.length },
        }),
      ),
      createElement("button", { type: "button", onClick: props.onLoadMoreParts }, "more-parts"),
      createElement("button", { type: "button", onClick: props.onLoadMoreNotes }, "more-notes"),
      createElement("button", { type: "button", onClick: props.onClear }, "clear"),
      createElement("button", { type: "button", onClick: props.onRetry }, "retry"),
    ),
}));

const SearchView = (await import("../../src/features/search/SearchView")).default;

type PartRes = { parts: { id: string }[]; totalItems: number; page: number };
type NoteRes = { posts: { id: string }[]; totalItems: number; page: number };
type Designer = { id: string; name: string; handle: string; worksCount: number };

const partRes = (ids: string[], total = ids.length): PartRes => ({
  parts: ids.map((id) => ({ id })),
  totalItems: total,
  page: 1,
});
const noteRes = (ids: string[], total = ids.length): NoteRes => ({
  posts: ids.map((id) => ({ id })),
  totalItems: total,
  page: 1,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/* 按 keyword 路由的响应注册表 */
const partsRoutes = new Map<string, PartRes | Promise<PartRes> | Error>();
const notesRoutes = new Map<string, NoteRes | Promise<NoteRes> | Error>();
const designerRoutes = new Map<string, Designer[] | Promise<Designer[]>>();
const worksRoutes = new Map<string, PartRes | Error>();

const renderView = () => render(createElement(SearchView, { models: [] }) as ReactElement);
const states = () => JSON.parse(screen.getByTestId("states").textContent || "{}");
const ids = (kind: "parts" | "notes") => screen.getByTestId(`${kind}-ids`).textContent;

const flush = async (n = 8) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await Promise.resolve();
  });
};

/** 输入关键词并推进 300ms 防抖 */
async function typeQuery(word: string) {
  fireEvent.change(screen.getByTestId("search-input"), { target: { value: word } });
  await act(async () => {
    vi.advanceTimersByTime(320);
    await Promise.resolve();
  });
}

const pick = (map: Map<string, unknown>, keyword: string, fallback: unknown) =>
  map.has(keyword) ? map.get(keyword) : fallback;

beforeEach(() => {
  vi.useFakeTimers();
  partsRoutes.clear();
  notesRoutes.clear();
  designerRoutes.clear();
  worksRoutes.clear();

  mocks.listModPartsPage.mockReset().mockImplementation((opts: { keyword?: string; authorId?: string }) => {
    if (opts.authorId) {
      const route = worksRoutes.get(opts.authorId);
      if (route instanceof Error) return Promise.reject(route);
      return Promise.resolve(route ?? partRes([]));
    }
    const route = pick(partsRoutes, opts.keyword ?? "", partRes([]));
    if (route instanceof Error) return Promise.reject(route);
    return Promise.resolve(route);
  });
  mocks.searchPostsPaged.mockReset().mockImplementation((opts: { keyword?: string }) => {
    const route = pick(notesRoutes, opts.keyword ?? "", noteRes([]));
    if (route instanceof Error) return Promise.reject(route);
    return Promise.resolve(route);
  });
  mocks.listModPartDesigners.mockReset().mockImplementation(() => {
    const key = "__all__";
    const route = designerRoutes.get(key);
    return Promise.resolve(route ?? []);
  });
  mocks.remember.mockReset();
});

afterEach(async () => {
  await act(async () => {
    vi.runOnlyPendingTimers();
    await Promise.resolve();
  });
  cleanup();
  vi.useRealTimers();
});

describe("SearchView 异步生命周期", () => {
  it("清空搜索词：在途响应不得把结果写回空搜索页", async () => {
    const partsPending = deferred<PartRes>();
    const notesPending = deferred<NoteRes>();
    partsRoutes.set("键盘", partsPending.promise);
    notesRoutes.set("键盘", notesPending.promise);

    renderView();
    await typeQuery("键盘");
    expect(states().parts.loading).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByText("clear"));
      await Promise.resolve();
    });
    expect(screen.queryByTestId("query")).toBeNull();

    await act(async () => {
      partsPending.resolve(partRes(["p_old"]));
      notesPending.resolve(noteRes(["n_old"]));
      await Promise.resolve();
    });

    partsRoutes.set("新词", partRes([]));
    notesRoutes.set("新词", noteRes([]));
    await typeQuery("新词");
    await flush();
    expect(ids("parts")).toBe("");
    expect(ids("notes")).toBe("");
  });

  it("快速切换关键词：先发的旧响应不得覆盖后发的新结果", async () => {
    const slowA = deferred<PartRes>();
    partsRoutes.set("键盘", slowA.promise);
    partsRoutes.set("键盘 键帽", partRes(["p_new"]));

    renderView();
    await typeQuery("键盘");
    await typeQuery("键盘 键帽");
    await flush();
    expect(screen.getByTestId("query").textContent).toBe("键盘 键帽");
    expect(ids("parts")).toBe("p_new");

    await act(async () => {
      slowA.resolve(partRes(["p_old"]));
      await Promise.resolve();
    });
    expect(ids("parts")).toBe("p_new");
  });

  it("设计师代表作 Promise.all 失败：不产生未处理拒绝，设计师结果照常展示", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      designerRoutes.set("__all__", [{ id: "d1", name: "甲", handle: "a", worksCount: 2 }]);
      worksRoutes.set("d1", new Error("代表作查询失败"));

      renderView();
      await typeQuery("甲");
      await flush();

      expect(states().designers.count).toBe(1);
      expect(states().designers.error).toBe(false);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("加载中 / 空结果 / 网络异常三态互斥", async () => {
    partsRoutes.set("空", partRes([]));
    notesRoutes.set("空", noteRes([]));
    renderView();
    await typeQuery("空");
    await flush();
    expect(states().parts).toMatchObject({ loading: false, error: false, total: 0 });
    expect(ids("parts")).toBe("");

    const failPart = deferred<PartRes>();
    partsRoutes.set("网络", failPart.promise);
    notesRoutes.set("网络", new Error("network"));
    await typeQuery("网络");
    expect(states().parts.loading).toBe(true);
    await act(async () => {
      failPart.reject(new Error("network"));
      await Promise.resolve();
    });
    await flush();
    expect(states().parts).toMatchObject({ loading: false, error: true });
    expect(states().notes).toMatchObject({ loading: false, error: true });
  });

  it("翻页与搜索条件隔离：换词后旧的「加载更多」响应被丢弃", async () => {
    partsRoutes.set("键盘", partRes(["p1"], 3));
    renderView();
    await typeQuery("键盘");
    await flush();
    expect(ids("parts")).toBe("p1");

    const moreDeferred = deferred<PartRes>();
    /* 第 2 页也要能按 keyword 路由：用一次性覆盖实现捕获这一次翻页请求 */
    mocks.listModPartsPage.mockImplementationOnce((opts: { authorId?: string }) => {
      if (opts.authorId) return Promise.resolve(partRes([]));
      return moreDeferred.promise;
    });

    await act(async () => {
      fireEvent.click(screen.getByText("more-parts"));
      await Promise.resolve();
    });
    expect(states().parts).toMatchObject({ loading: false, loadingMore: true, total: 3 });
    expect(ids("parts")).toBe("p1");

    partsRoutes.set("键盘 轴", partRes(["p_new"], 1));
    await typeQuery("键盘 轴");
    await flush();
    expect(ids("parts")).toBe("p_new");

    await act(async () => {
      moreDeferred.resolve(partRes(["p_page2"], 3));
      await Promise.resolve();
    });
    await flush();
    expect(ids("parts")).toBe("p_new");
    expect(states().parts).toMatchObject({ loading: false, loadingMore: false, total: 1 });
  });
});
