// @vitest-environment happy-dom
/**
 * 全局搜索的异步生命周期（V3.1.5 P2 第四批；复审版）：
 *   - 清空搜索词后旧请求不得恢复结果；
 *   - 快速切换关键词时旧响应不得覆盖最新结果；
 *   - 设计师代表作的 Promise.all 失败不产生未处理拒绝、也不打挂设计师结果；
 *   - 加载中 / 空结果 / 网络异常三态互斥；
 *   - 翻页用 API 的 page / totalPages 推进；失败不推进页码、保留已加载结果并可重试；
 *   - 改件筛选只重取改件分组，不触发笔记/设计师请求；切换筛选期间旧响应不闪回。
 *
 * 请求按 keyword(+category) 路由，用例之间互不串味。
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listModPartsPage: vi.fn(),
  searchPostsPaged: vi.fn(),
  listDesignersPage: vi.fn(),
  remember: vi.fn(),
  clearHistory: vi.fn(),
}));

vi.mock("@/lib/api/modparts/kitSearch", () => ({
  KIT_PAGE_SIZE: 30,
  searchKits: async () => ({ items: [], total: 0 }),
}));

vi.mock("@/lib/api", () => ({
  listModPartsPage: mocks.listModPartsPage,
  searchPostsPaged: mocks.searchPostsPaged,
  listDesignersPage: mocks.listDesignersPage,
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
    parts: {
      items: { id: string }[];
      loading: boolean;
      loadingMore: boolean;
      error: boolean;
      total: number;
      page: number;
      totalPages: number;
    };
    notes: { items: { id: string }[]; loading: boolean; loadingMore: boolean; error: boolean; total: number };
    designers: {
      items: { id: string }[];
      loading: boolean;
      loadingMore: boolean;
      error: boolean;
      page: number;
      totalPages: number;
    };
    onLoadMoreParts: () => void;
    onLoadMoreNotes: () => void;
    onPartCategory: (next: string) => void;
    onClear: () => void;
    onRetryParts: () => void;
    onRetryNotes: () => void;
    onLoadMoreDesigners: () => void;
    onRetryDesigners: () => void;
  }) =>
    createElement(
      "div",
      null,
      createElement("span", { "data-testid": "query" }, props.query),
      createElement("span", { "data-testid": "parts-ids" }, props.parts.items.map((p) => p.id).join(",")),
      createElement("span", { "data-testid": "notes-ids" }, props.notes.items.map((p) => p.id).join(",")),
      createElement("span", { "data-testid": "designer-ids" }, props.designers.items.map((d) => d.id).join(",")),
      createElement(
        "span",
        { "data-testid": "states" },
        JSON.stringify({
          parts: {
            loading: props.parts.loading,
            loadingMore: props.parts.loadingMore,
            error: props.parts.error,
            total: props.parts.total,
            page: props.parts.page,
            totalPages: props.parts.totalPages,
          },
          notes: {
            loading: props.notes.loading,
            loadingMore: props.notes.loadingMore,
            error: props.notes.error,
            total: props.notes.total,
          },
          designers: {
            loading: props.designers.loading,
            loadingMore: props.designers.loadingMore ?? false,
            error: props.designers.error,
            count: props.designers.items.length,
            page: props.designers.page ?? 0,
            totalPages: props.designers.totalPages ?? 0,
          },
        }),
      ),
      createElement("button", { type: "button", onClick: props.onLoadMoreParts }, "more-parts"),
      createElement("button", { type: "button", onClick: props.onLoadMoreNotes }, "more-notes"),
      createElement("button", { type: "button", onClick: () => props.onPartCategory("b") }, "cat-b"),
      createElement("button", { type: "button", onClick: () => props.onPartCategory("c") }, "cat-c"),
      createElement("button", { type: "button", onClick: props.onClear }, "clear"),
      createElement("button", { type: "button", onClick: props.onRetryParts }, "retry-parts"),
      createElement("button", { type: "button", onClick: props.onRetryNotes }, "retry-notes"),
      createElement("button", { type: "button", onClick: props.onRetryDesigners }, "retry-designers"),
      createElement("button", { type: "button", onClick: props.onLoadMoreDesigners }, "more-designers"),
    ),
}));

const SearchView = (await import("../../src/features/search/SearchView")).default;

type PartRes = { parts: { id: string }[]; totalItems: number; totalPages: number; page: number };
type NoteRes = { posts: { id: string }[]; totalItems: number; totalPages: number; page: number };
type Designer = { id: string; name: string; handle: string; worksCount: number };

const partRes = (ids: string[], total = ids.length, page = 1, totalPages = 1): PartRes => ({
  parts: ids.map((id) => ({ id })),
  totalItems: total,
  totalPages,
  page,
});
const noteRes = (ids: string[], total = ids.length, page = 1, totalPages = 1): NoteRes => ({
  posts: ids.map((id) => ({ id })),
  totalItems: total,
  totalPages,
  page,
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

const partsRoutes = new Map<string, PartRes | Promise<PartRes> | Error>();
const notesRoutes = new Map<string, NoteRes | Promise<NoteRes> | Error>();
const designerRoutes = new Map<string, Designer[]>();
const designerWorkRoutes = new Map<string, string[]>();
let slowDesignerPage: ReturnType<typeof deferred<{
  designers: { id: string; handle: string; name: string; worksCount: number; works: { id: string; effectPhotos: never[] }[] }[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
}>>;
const worksRoutes = new Map<string, PartRes | Error>();
const routeKey = (keyword: string, category = "") => `${keyword}|${category}`;

const renderView = () => render(createElement(SearchView, { models: [] }) as ReactElement);
const states = () => JSON.parse(screen.getByTestId("states").textContent || "{}");
const ids = (kind: "parts" | "notes") => screen.getByTestId(`${kind}-ids`).textContent;

const flush = async (n = 8) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await Promise.resolve();
  });
};

async function typeQuery(word: string) {
  fireEvent.change(screen.getByTestId("search-input"), { target: { value: word } });
  await act(async () => {
    vi.advanceTimersByTime(320);
    await Promise.resolve();
  });
}

const pick = (map: Map<string, unknown>, key: string, fallback: unknown) => (map.has(key) ? map.get(key) : fallback);

beforeEach(() => {
  vi.useFakeTimers();
  partsRoutes.clear();
  notesRoutes.clear();
  designerRoutes.clear();
  designerWorkRoutes.clear();
  worksRoutes.clear();

  mocks.listModPartsPage.mockReset().mockImplementation((opts: { keyword?: string; category?: string; authorId?: string }) => {
    if (opts.authorId) {
      const route = worksRoutes.get(opts.authorId);
      if (route instanceof Error) return Promise.reject(route);
      return Promise.resolve(route ?? partRes([]));
    }
    const route = pick(partsRoutes, routeKey(opts.keyword ?? "", opts.category ?? ""), partRes([]));
    if (route instanceof Error) return Promise.reject(route);
    return Promise.resolve(route);
  });
  mocks.searchPostsPaged.mockReset().mockImplementation((opts: { keyword?: string }) => {
    const route = pick(notesRoutes, opts.keyword ?? "", noteRes([]));
    if (route instanceof Error) return Promise.reject(route);
    return Promise.resolve(route);
  });
  mocks.listDesignersPage.mockReset().mockImplementation((opts: { keyword?: string; perPage?: number }) => {
    const all = designerRoutes.get("__all__") ?? [];
    const kw = (opts.keyword ?? "").trim().toLowerCase();
    const hit: Designer[] = kw
      ? all.filter((d) => d.name.toLowerCase().includes(kw) || d.handle.toLowerCase().includes(kw))
      : all;
    return Promise.resolve({
      designers: hit.map((d) => ({
        id: d.id,
        handle: d.handle,
        name: d.name,
        worksCount: d.worksCount,
        works: (designerWorkRoutes.get(d.id) ?? []).map((id: string) => ({ id, effectPhotos: [] })),
      })),
      totalItems: hit.length,
      totalPages: 1,
      page: 1,
      perPage: opts.perPage ?? 20,
    });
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
    partsRoutes.set(routeKey("键盘"), partsPending.promise);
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

    partsRoutes.set(routeKey("新词"), partRes([]));
    notesRoutes.set("新词", noteRes([]));
    await typeQuery("新词");
    await flush();
    expect(ids("parts")).toBe("");
    expect(ids("notes")).toBe("");
  });

  it("快速切换关键词：先发的旧响应不得覆盖后发的新结果", async () => {
    const slowA = deferred<PartRes>();
    partsRoutes.set(routeKey("键盘"), slowA.promise);
    partsRoutes.set(routeKey("键盘 键帽"), partRes(["p_new"]));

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

  it("设计师代表作缺失：不产生未处理拒绝，设计师结果照常展示", async () => {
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
    partsRoutes.set(routeKey("空"), partRes([]));
    notesRoutes.set("空", noteRes([]));
    renderView();
    await typeQuery("空");
    await flush();
    expect(states().parts).toMatchObject({ loading: false, error: false, total: 0 });
    expect(ids("parts")).toBe("");

    const failPart = deferred<PartRes>();
    partsRoutes.set(routeKey("网络"), failPart.promise);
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

  it("翻页用 API 的 page/totalPages 推进：结果重复也正确前进，失败不推进页码并可重试", async () => {
    partsRoutes.set(routeKey("键盘"), partRes(["p1"], 3, 1, 2));
    renderView();
    await typeQuery("键盘");
    await flush();
    expect(ids("parts")).toBe("p1");
    expect(states().parts).toMatchObject({ page: 1, totalPages: 2 });

    /* 第 2 页：先失败 */
    const failMore = deferred<PartRes>();
    mocks.listModPartsPage.mockImplementationOnce(() => failMore.promise);
    await act(async () => {
      fireEvent.click(screen.getByText("more-parts"));
      await Promise.resolve();
    });
    expect(states().parts).toMatchObject({ loadingMore: true });
    await act(async () => {
      failMore.reject(new Error("page 2 failed"));
      await Promise.resolve();
    });
    await flush();
    /* 失败：保留已有结果，页码不动，错误态可重试 */
    expect(ids("parts")).toBe("p1");
    expect(states().parts).toMatchObject({ page: 1, loadingMore: false, error: true });

    /* 重试同一页：API 返回第 2 页，且内容与第 1 页重复（去重后条数不变），页码仍要前进 */
    const retryMore = deferred<PartRes>();
    mocks.listModPartsPage.mockImplementationOnce(() => retryMore.promise);
    await act(async () => {
      fireEvent.click(screen.getByText("more-parts"));
      await Promise.resolve();
    });
    await act(async () => {
      retryMore.resolve(partRes(["p1"], 3, 2, 2));
      await Promise.resolve();
    });
    await flush();
    expect(mocks.listModPartsPage.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2 });
    expect(ids("parts")).toBe("p1");
    expect(states().parts).toMatchObject({ page: 2, totalPages: 2, error: false, loadingMore: false });
  });

  it("改件筛选只重取改件分组，不触发笔记/设计师请求", async () => {
    partsRoutes.set(routeKey("键盘"), partRes(["p1"], 1, 1, 1));
    partsRoutes.set(routeKey("键盘", "b"), partRes(["p_b"], 1, 1, 1));
    notesRoutes.set("键盘", noteRes(["n1"]));
    designerRoutes.set("__all__", []);

    renderView();
    await typeQuery("键盘");
    await flush();
    const notesCalls = mocks.searchPostsPaged.mock.calls.length;
    const designerCalls = mocks.listDesignersPage.mock.calls.length;
    const partsCalls = mocks.listModPartsPage.mock.calls.length;

    await act(async () => {
      fireEvent.click(screen.getByText("cat-b"));
      await Promise.resolve();
    });
    await flush();

    expect(mocks.listModPartsPage.mock.calls.length).toBe(partsCalls + 1);
    expect(mocks.listModPartsPage.mock.calls.at(-1)?.[0]).toMatchObject({ category: "b", page: 1 });
    expect(ids("parts")).toBe("p_b");
    expect(mocks.searchPostsPaged.mock.calls.length).toBe(notesCalls);
    expect(mocks.listDesignersPage.mock.calls.length).toBe(designerCalls);
    expect(ids("notes")).toBe("n1");
  });

  it("快速切换筛选：B 迟到、C 先返回 → 始终展示 C 的结果", async () => {
    partsRoutes.set(routeKey("键盘"), partRes(["p1"], 1, 1, 1));
    const slowB = deferred<PartRes>();
    partsRoutes.set(routeKey("键盘", "b"), slowB.promise);
    partsRoutes.set(routeKey("键盘", "c"), partRes(["p_c"], 1, 1, 1));

    renderView();
    await typeQuery("键盘");
    await flush();
    expect(ids("parts")).toBe("p1");

    /* B 在途 → 切到 C（C 立刻返回）→ B 迟到 */
    await act(async () => {
      fireEvent.click(screen.getByText("cat-b"));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByText("cat-c"));
      await Promise.resolve();
    });
    await flush();
    expect(ids("parts")).toBe("p_c");

    await act(async () => {
      slowB.resolve(partRes(["p_b"]));
      await Promise.resolve();
    });
    await flush();
    expect(ids("parts")).toBe("p_c");
  });

  it("翻页期间换词：旧翻页响应与旧翻页异常都不得污染新查询", async () => {
    partsRoutes.set(routeKey("键盘"), partRes(["p1"], 3, 1, 2));
    renderView();
    await typeQuery("键盘");
    await flush();
    expect(ids("parts")).toBe("p1");

    /* 翻页在途（第 2 页挂起） */
    const slowPage = deferred<PartRes>();
    mocks.listModPartsPage.mockImplementationOnce(() => slowPage.promise);
    await act(async () => {
      fireEvent.click(screen.getByText("more-parts"));
      await Promise.resolve();
    });
    expect(states().parts).toMatchObject({ loadingMore: true });

    /* 还没返回就换词，新词立刻出结果 */
    partsRoutes.set(routeKey("键盘 轴"), partRes(["p_new"], 1, 1, 1));
    await typeQuery("键盘 轴");
    await flush();
    expect(ids("parts")).toBe("p_new");

    /* 旧翻页成功：丢弃 */
    await act(async () => {
      slowPage.resolve(partRes(["p_old_page2"], 3, 2, 2));
      await Promise.resolve();
    });
    await flush();
    expect(ids("parts")).toBe("p_new");
    expect(states().parts).toMatchObject({ page: 1, totalPages: 1, loadingMore: false, error: false });

  });

  it("旧翻页异常不得污染新查询", async () => {
    partsRoutes.set(routeKey("旧词"), partRes(["old1"], 3, 1, 2));
    renderView();
    await typeQuery("旧词");
    await flush();
    expect(ids("parts")).toBe("old1");

    const failingPage = deferred<PartRes>();
    mocks.listModPartsPage.mockImplementationOnce(() => failingPage.promise);
    await act(async () => {
      fireEvent.click(screen.getByText("more-parts"));
      await Promise.resolve();
    });

    partsRoutes.set(routeKey("新词"), partRes(["fresh"], 1, 1, 1));
    await typeQuery("新词");
    await flush();
    expect(ids("parts")).toBe("fresh");

    await act(async () => {
      failingPage.reject(new Error("old page fail"));
      await Promise.resolve();
    });
    await flush();
    expect(ids("parts")).toBe("fresh");
    expect(states().parts).toMatchObject({ error: false, loadingMore: false, page: 1 });
  });;
});

describe("SearchView 设计师分组分页", () => {
  it("设计师翻页：追加下一页；失败保留已加载并同页重试", async () => {
    designerRoutes.set("__all__", [
      { id: "d1", name: "甲", handle: "a", worksCount: 1 },
      { id: "d2", name: "乙", handle: "b", worksCount: 1 },
    ]);
    let page2 = deferred<{ designers: { id: string; handle: string; name: string; worksCount: number; works: { id: string; effectPhotos: never[] }[] }[]; totalItems: number; totalPages: number; page: number; perPage: number }>();
    mocks.listDesignersPage.mockImplementation((opts: { page?: number; keyword?: string }) => {
      if ((opts.page ?? 1) === 1) {
        return Promise.resolve({
          designers: [{ id: "d1", handle: "a", name: "甲", worksCount: 1, works: [] }],
          totalItems: 2,
          totalPages: 2,
          page: 1,
          perPage: 20,
        });
      }
      return page2.promise;
    });

    renderView();
    await typeQuery("甲");
    await flush();
    expect(screen.getByTestId("designer-ids").textContent).toBe("d1");

    await act(async () => {
      fireEvent.click(screen.getByText("more-designers"));
      await Promise.resolve();
    });
    expect(states().designers.loadingMore).toBe(true);

    await act(async () => {
      page2.reject(new Error("page2 failed"));
      await Promise.resolve();
    });
    await flush();
    expect(screen.getByTestId("designer-ids").textContent).toBe("d1");
    expect(states().designers).toMatchObject({ loadingMore: false, error: true, page: 1, totalPages: 2 });

    /* 重试同一页 */
    const retry = deferred<{ designers: { id: string; handle: string; name: string; worksCount: number; works: { id: string; effectPhotos: never[] }[] }[]; totalItems: number; totalPages: number; page: number; perPage: number }>();
    mocks.listDesignersPage.mockImplementationOnce(() => retry.promise);
    await act(async () => {
      fireEvent.click(screen.getByText("more-designers"));
      await Promise.resolve();
    });
    await act(async () => {
      retry.resolve({
        designers: [{ id: "d2", handle: "b", name: "乙", worksCount: 1, works: [] }],
        totalItems: 2,
        totalPages: 2,
        page: 2,
        perPage: 20,
      });
      await Promise.resolve();
    });
    await flush();
    expect(mocks.listDesignersPage.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2 });
    expect(screen.getByTestId("designer-ids").textContent).toBe("d1,d2");
  });

  it("设计师翻页期间换词：旧翻页响应被丢弃", async () => {
    slowDesignerPage = deferred();
    mocks.listDesignersPage.mockImplementation((opts: { page?: number; keyword?: string }) => {
      if ((opts.keyword ?? "") === "旧词" && (opts.page ?? 1) === 1) {
        return Promise.resolve({
          designers: [{ id: "old1", handle: "o", name: "旧词", worksCount: 2, works: [] }],
          totalItems: 2,
          totalPages: 2,
          page: 1,
          perPage: 20,
        });
      }
      if ((opts.keyword ?? "") === "旧词") return slowDesignerPage.promise;
      return Promise.resolve({
        designers: [{ id: "new1", handle: "n", name: "新词", worksCount: 1, works: [] }],
        totalItems: 1,
        totalPages: 1,
        page: 1,
        perPage: 20,
      });
    });

    renderView();
    await typeQuery("旧词");
    await flush();
    expect(screen.getByTestId("designer-ids").textContent).toBe("old1");

    await act(async () => {
      fireEvent.click(screen.getByText("more-designers"));
      await Promise.resolve();
    });
    await typeQuery("新词");
    await flush();
    expect(screen.getByTestId("designer-ids").textContent).toBe("new1");

    await act(async () => {
      slowDesignerPage.resolve({
        designers: [{ id: "old2", handle: "o2", name: "旧页", worksCount: 2, works: [] }],
        totalItems: 2,
        totalPages: 2,
        page: 2,
        perPage: 20,
      });
      await Promise.resolve();
    });
    await flush();
    expect(screen.getByTestId("designer-ids").textContent).toBe("new1");
  });
});
