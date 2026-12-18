// @vitest-environment happy-dom
/**
 * 首页非首屏频道「首次访问才挂载」回归（2026-12-07 首屏性能批）。
 *
 * 旧行为：论坛 20 条帖子行 + 官方 5 张组织卡在首屏就渲染（display:none 隐藏），
 * 客户端还要为它们取数/水合。新行为沿用「关注」频道语义：
 *   - 首屏只有发现流；
 *   - 第一次点开资讯/官方才挂载（动态 import），之后切走不卸载 —— 状态与滚动位置保留。
 *
 * 说明：这里把 next/dynamic 打桩成同步占位，专注验证 HomeTabs 的 visited 门控；
 * 真实的代码分割与字节数由 scripts/perf/home-bundle.mjs 验证。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlazaPage } from "../../src/lib/api/posts/queries";

vi.mock("next/dynamic", () => ({
  default: () => () => createElement("div", { "data-dynamic": "true" }),
}));

const renderPlaza = vi.hoisted(() => vi.fn());
vi.mock("@/features/feed/PlazaFeedLoader", () => ({
  default: () => { renderPlaza(); return createElement("div", { "data-plaza": "true" }); },
}));

vi.mock("@/lib/api/posts/local", () => ({
  getVisibleLocalPosts: () => [],
  reconcileLocalPosts: async () => null,
}));

const emptyPage: PlazaPage = {
  items: [],
  totalItems: 0,
  page: 1,
  totalPages: 1,
  paged: false,
  remote: true,
};

/* happy-dom 缺 ResizeObserver / scrollTo 的实现 */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;
window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;

const { default: HomeTabs } = await import("../../src/features/feed/HomeTabs");

const viewport = (window as unknown as import("happy-dom").Window).happyDOM;
afterEach(() => {
  cleanup();
  viewport.setWindowSize({ width: 1024, height: 768 });
});

describe("首页非首屏频道首次访问才挂载", () => {
  it("首屏只渲染发现流，资讯/官方不挂载", () => {
    const { container } = render(createElement(HomeTabs, { plazaInitial: emptyPage, ads: [] }));
    expect(container.querySelector("#lm-panel-plaza [data-plaza]")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "论坛" })).toBeNull();
    expect(container.querySelector("#lm-panel-forum")).toBeNull();
    expect(container.querySelector("#lm-panel-news [data-dynamic]")).toBeNull();
    expect(container.querySelector("#lm-panel-official [data-dynamic]")).toBeNull();
  });

  it("点开资讯才挂载；切走不卸载（display:none 保留状态与滚动位置）", () => {
    const { container } = render(createElement(HomeTabs, { plazaInitial: emptyPage, ads: [] }));
    const news = container.querySelector("#lm-panel-news") as HTMLElement;
    fireEvent.click(screen.getByRole("tab", { name: "资讯" }));
    expect(news.querySelector("[data-dynamic]")).toBeTruthy();
    expect(news.style.display).toBe("block");
    fireEvent.click(screen.getByRole("tab", { name: "发现" }));
    expect(news.querySelector("[data-dynamic]")).toBeTruthy();
    expect(news.style.display).toBe("none");
  });

  it("发现排序跟随频道栏收起和展开，切换频道时保留排序", () => {
    viewport.setWindowSize({ width: 390, height: 844 });
    const initial = { ...emptyPage, items: [{ id: "p", tags: ["素组"] }] } as PlazaPage;
    const { container } = render(createElement(HomeTabs, { plazaInitial: initial, ads: [] }));
    const bar = container.querySelector(".lm-channelbar")!;
    expect(bar.classList.contains("lm-channelbar--shown")).toBe(false);
    expect(bar.querySelector(".lm-plaza__sort")).toBeTruthy();
    expect(container.querySelector("#lm-panel-plaza .lm-plaza__sort")).toBeNull();
    const renders = renderPlaza.mock.calls.length;
    fireEvent.wheel(window, { deltaY: -20 });
    expect(renderPlaza).toHaveBeenCalledTimes(renders);
    expect(bar.classList.contains("lm-channelbar--shown")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "最新" }));
    fireEvent.click(screen.getByRole("tab", { name: "官方" }));
    expect(bar.querySelector(".lm-plaza__sort")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "发现" }));
    expect(screen.getByRole("button", { name: "最新" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("桌面端频道栏常驻，滚轮不切换移动端显隐状态", () => {
    const { container } = render(createElement(HomeTabs, { plazaInitial: emptyPage, ads: [] }));
    fireEvent.wheel(window, { deltaY: -20 });
    expect(container.querySelector(".lm-channelbar--shown")).toBeNull();
  });

  it("点开官方才挂载官方列表", () => {
    const { container } = render(createElement(HomeTabs, { plazaInitial: emptyPage, ads: [] }));
    const official = container.querySelector("#lm-panel-official") as HTMLElement;
    expect(official.querySelector("[data-dynamic]")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "官方" }));
    expect(official.querySelector("[data-dynamic]")).toBeTruthy();
  });
});
