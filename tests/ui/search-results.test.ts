// @vitest-environment happy-dom
/**
 * SearchResults 分组独立渲染（V3.1.5 P2 第四批）：
 *   - 任一分组失败不把整页打成错误；其它分组与模型标签照常可用；
 *   - 翻页失败保留已加载结果并给重试入口；
 *   - 改件筛选无结果时筛选器仍在；
 *   - 渲染层按 query/category 校验归属，旧结果不会闪回。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BuildModelSummary } from "../../src/lib/types";

vi.mock("@/components/ui/States", () => ({
  EmptyState: ({ text }: { text: string }) => createElement("p", { "data-testid": "empty" }, text),
  SkeletonGrid: () => createElement("div", { "data-testid": "skeleton-grid" }),
  SkeletonRows: () => createElement("div", { "data-testid": "skeleton-rows" }),
}));

vi.mock("@/components/ui/SectionHeader", () => ({
  default: ({ title, extra }: { title: string; extra?: React.ReactNode }) =>
    createElement("h2", { "data-testid": "section" }, title, extra ?? null),
}));

vi.mock("@/components/post/NoteCard", () => ({
  default: ({ post }: { post: { id: string } }) => createElement("div", { "data-testid": "note" }, post.id),
}));

vi.mock("@/features/build/ModelCard", () => ({
  default: ({ model }: { model: { id: string } }) => createElement("div", { "data-testid": "model" }, model.id),
}));

vi.mock("@/features/modparts/ModPartCard", () => ({
  default: ({ part }: { part: { id: string } }) => createElement("div", { "data-testid": "part" }, part.id),
}));

vi.mock("@/features/profile/FollowButton", () => ({ default: () => null }));
vi.mock("@/components/ui/Cover", () => ({ default: () => null }));
vi.mock("@/components/ui/AvatarLink", () => ({ default: () => null }));
vi.mock("@/components/ui/Button", () => ({
  default: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) =>
    createElement("button", { type: "button", onClick }, children),
}));
vi.mock("@/features/search/PartCategoryFilter", () => ({
  default: ({ category, onChange }: { category: string; onChange: (next: string) => void }) =>
    createElement(
      "button",
      { type: "button", "data-testid": "category-filter", onClick: () => onChange("b") },
      "筛选:" + category,
    ),
}));
vi.mock("@/lib/modPartAvailability", () => ({ canPreviewModPart: () => true }));

const SearchResults = (await import("../../src/features/search/SearchResults")).default;

const parts = (over: Record<string, unknown> = {}) => ({
  items: [],
  total: 0,
  page: 0,
  totalPages: 0,
  loading: false,
  loadingMore: false,
  error: false,
  query: "键盘",
  category: "",
  ...over,
});
const notes = (over: Record<string, unknown> = {}) => ({
  items: [],
  total: 0,
  page: 0,
  totalPages: 0,
  loading: false,
  loadingMore: false,
  error: false,
  query: "键盘",
  ...over,
});
const users = (over: Record<string, unknown> = {}) => ({
  items: [],
  total: 0,
  page: 0,
  totalPages: 0,
  loadingMore: false,
  loading: false,
  error: false,
  query: "键盘",
  ...over,
});

const modPart = (id: string) => ({ id, title: id, effectPhotos: [], status: "published" }) as never;
const note = (id: string) => ({ id, title: id }) as never;
const model = (id: string) => ({ id, name: id }) as unknown as BuildModelSummary;

type Overrides = {
  tab?: "all" | "parts" | "notes" | "users" | "models";
  query?: string;
  partCategory?: string;
  parts?: Record<string, unknown>;
  notes?: Record<string, unknown>;
  users?: Record<string, unknown>;
  models?: BuildModelSummary[];
  onLoadMoreParts?: () => void;
  onRetryParts?: () => void;
  onRetryNotes?: () => void;
  onRetryUsers?: () => void;
  onLoadMoreUsers?: () => void;
};

function view(over: Overrides = {}): ReactElement {
  return createElement(SearchResults, {
    tab: over.tab ?? "all",
    query: over.query ?? "键盘",
    models: over.models ?? [],
    kits: { kind: "exact", hints: undefined, literal: false, query: over.query ?? "键盘", items: [], page: 1, total: 0, more: false, loading: false, error: false, retry: vi.fn(), next: vi.fn() },
    parts: parts(over.parts),
    notes: notes(over.notes),
    users: users(over.users),
    partCategory: over.partCategory ?? "",
    onPartCategory: vi.fn(),
    onSeeMore: vi.fn(),
    onLoadMoreParts: over.onLoadMoreParts ?? vi.fn(),
    onLoadMoreNotes: vi.fn(),
    onRetryParts: over.onRetryParts ?? vi.fn(),
    onRetryNotes: over.onRetryNotes ?? vi.fn(),
    onRetryUsers: over.onRetryUsers ?? vi.fn(),
    onLoadMoreUsers: over.onLoadMoreUsers ?? vi.fn(),
    onClear: vi.fn(),
  });
}

afterEach(() => cleanup());

describe("SearchResults 分组独立", () => {
  it("改件分组失败不拖垮整页：笔记与模型照常展示", () => {
    render(
      view({
        parts: { error: true },
        notes: { items: [note("n1")] },
        models: [model("m1")],
      }),
    );
    expect(screen.getAllByText(/改件加载失败/).length).toBeGreaterThan(0);
    expect(screen.getByTestId("note").textContent).toBe("n1");
    expect(screen.getByTestId("model").textContent).toBe("m1");
    /* 不再有整页错误 */
    expect(screen.queryByText("搜索失败，请检查网络后重试。")).toBeNull();
  });

  it("模型标签不受远程失败影响", () => {
    render(view({ tab: "models", parts: { error: true }, notes: { error: true }, models: [model("m1")] }));
    expect(screen.getByTestId("model").textContent).toBe("m1");
    expect(screen.queryByText(/加载失败/)).toBeNull();
  });

  it("翻页失败：保留已加载结果并给重试入口", () => {
    const onLoadMore = vi.fn();
    const onRetry = vi.fn();
    render(
      view({
        tab: "parts",
        parts: { items: [modPart("p1")], total: 3, page: 1, totalPages: 2, error: true },
        onLoadMoreParts: onLoadMore,
        onRetryParts: onRetry,
      }),
    );
    expect(screen.getByTestId("part").textContent).toBe("p1");
    expect(screen.getByText(/更多改件加载失败/)).not.toBeNull();
    fireEvent.click(screen.getByText("重试"));
    expect(onLoadMore).toHaveBeenCalledTimes(1); // 重试 = 再拉同一页
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("改件筛选无结果时筛选器仍然在", () => {
    render(view({ tab: "parts", partCategory: "b", parts: { items: [], error: false, loading: false, category: "b" } }));
    expect(screen.getByTestId("category-filter").textContent).toContain("筛选:b");
    expect(screen.getByTestId("empty").textContent).toContain("没有找到");
  });

  it("结果不属于当前查询条件时按加载中处理（不闪回旧结果）", () => {
    render(view({ tab: "parts", query: "新词", parts: { items: [modPart("p_old")], query: "旧词" } }));
    expect(screen.queryByTestId("part")).toBeNull();
    expect(screen.getByTestId("skeleton-grid")).not.toBeNull();
  });

  it("改件筛选与结果归属绑定：query 同名但 category 不符也不显示", () => {
    render(
      view({
        tab: "parts",
        partCategory: "b",
        parts: { items: [modPart("p_old")], query: "键盘", category: "" },
      }),
    );
    expect(screen.queryByTestId("part")).toBeNull();
    expect(screen.getByTestId("skeleton-grid")).not.toBeNull();
  });

  it("综合标签：改件分组加载/空/失败时都保留分组头与筛选器", () => {
    const cases = [
      { label: "加载中", parts: { loading: true } },
      { label: "空结果", parts: { items: [] } },
      { label: "失败", parts: { error: true } },
    ];
    for (const item of cases) {
      const { unmount } = render(view({ parts: item.parts }));
      expect(screen.getByTestId("category-filter")).not.toBeNull();
      expect(screen.getAllByTestId("section").some((el) => (el.textContent ?? "").includes("改件作品"))).toBe(true);
      unmount();
    }
  });

  it("综合标签：改件失败时其它分组仍然展示", () => {
    render(view({ parts: { error: true }, notes: { items: [note("n1")] }, models: [model("m1")] }));
    expect(screen.getByTestId("category-filter")).not.toBeNull();
    expect(screen.getByTestId("note").textContent).toBe("n1");
    expect(screen.getByTestId("model").textContent).toBe("m1");
  });
});

describe("SearchResults 用户分页（真实渲染与点击）", () => {
  const many = (n: number, start = 1) =>
    Array.from({ length: n }, (_, i) => ({
      id: `d${start + i}`,
      handle: `h${start + i}`,
      name: `用户${start + i}`,
      worksCount: 3,
    }));
  /* UserRow 是组件内部的真实渲染：按名称计数即可 */
  const rendered = () => screen.queryAllByText(/^用户\d+$/).length;

  it("超过 20 位匹配：渲染 20 条 + 加载更多（已加载/总数）", () => {
    render(view({ tab: "users", users: { items: many(20), total: 25, page: 1, totalPages: 2 } }));
    expect(rendered()).toBe(20);
    expect(screen.getByText("加载更多（20/25）")).not.toBeNull();
  });

  it("点击加载更多会调用翻页回调；翻页中显示「正在加载更多…」且按钮消失", () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(
      view({ tab: "users", users: { items: many(20), total: 25, page: 1, totalPages: 2 }, onLoadMoreUsers: onLoadMore }),
    );
    fireEvent.click(screen.getByText("加载更多（20/25）"));
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    rerender(
      view({ tab: "users", users: { items: many(20), total: 25, page: 1, totalPages: 2, loadingMore: true } }),
    );
    expect(screen.getByText("正在加载更多…")).not.toBeNull();
    expect(screen.queryByText(/^加载更多（/)).toBeNull();
  });

  it("追加第二页后按钮消失，总数用 total", () => {
    render(view({ tab: "users", users: { items: many(25), total: 25, page: 2, totalPages: 2 } }));
    expect(rendered()).toBe(25);
    expect(screen.queryByText(/^加载更多（/)).toBeNull();
  });

  it("翻页失败：保留已加载列表、只留一个重试入口（读同一页）", () => {
    const onLoadMore = vi.fn();
    render(
      view({
        tab: "users",
        users: { items: many(20), total: 25, page: 1, totalPages: 2, error: true },
        onLoadMoreUsers: onLoadMore,
      }),
    );
    expect(rendered()).toBe(20);
    expect(screen.queryByText(/^加载更多（/)).toBeNull();
    expect(screen.getAllByText("重试").length).toBe(1);
    fireEvent.click(screen.getByText("重试"));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it("综合标签显示用户总数", () => {
    render(
      view({
        users: {
          items: [{ id: "d1", handle: "h1", name: "甲", worksCount: 2 }],
          total: 7,
          page: 1,
          totalPages: 1,
        },
      }),
    );
    expect(screen.getByText("共 7 位用户")).not.toBeNull();
  });

  it("用户卡片只展示前三件代表作，空作品不占位", () => {
    const works = [1, 2, 3, 4].map(n => ({ id: "w" + n, title: "作品" + n, effectPhotos: [] }));
    render(view({
      tab: "users",
      users: {
        items: [
          { id: "d1", name: "甲", handle: "h1", worksCount: 4, works },
          { id: "d2", name: "乙", handle: "h2", worksCount: 0, works: [] },
        ],
        total: 2, page: 1, totalPages: 1,
      },
    }));
    expect(screen.getAllByRole("link", { name: /查看改件/ })).toHaveLength(3);
    expect(screen.queryByText("暂无公开作品")).not.toBeNull();
    expect(screen.getByRole("link", { name: "查看改件：作品1" }).getAttribute("href")).toBe("/mod-parts/w1");
  });

  it("认证用户显示「认证设计师」徽章；仅 official 的显示「官方认证」", () => {
    render(
      view({
        tab: "users",
        users: {
          items: [
            { id: "d1", handle: "h1", name: "甲", worksCount: 0, codes: ["certified"] },
            { id: "d2", handle: "h2", name: "乙", worksCount: 0, official: true },
            { id: "d3", handle: "h3", name: "丙", worksCount: 0 },
          ],
          total: 3,
          page: 1,
          totalPages: 1,
        },
      }),
    );
    expect(screen.getAllByText("认证设计师").length).toBe(1);
    expect(screen.getAllByText("官方认证").length).toBe(1);
    /* 未认证用户不显示任何认证徽章 */
    expect(screen.queryByText("丙")?.parentElement?.textContent).not.toContain("认证");
  });
});
