// @vitest-environment happy-dom
/**
 * R-13：店铺审核（部分缺口）回归。
 *   ① listShopsByOwner 必须过滤 status="disabled"（主页店铺行与「设计作品」tab 入口
 *      不再为停用店铺计数/渲染）；
 *   ② ProfileTabs 的「官方认证」徽章只在 owner official=true 时渲染（此前无条件渲染，
 *      普通玩家主页也挂官方认证 = 虚假背书）。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));

vi.mock("../../src/lib/api/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/api/core")>();
  return {
    ...actual,
    remoteBoot: async () => true,
    demoLocal: () => false,
    listRows: async () => backend.rows,
  };
});

/* Tabs 走 next/dynamic（Radix），UI 单测里用同构壳替换：面板全量渲染，
   便于断言「店铺行 / 徽章是否出现」。 */
vi.mock("@/components/ui/Tabs", () => ({
  default: ({ panels }: { panels?: Record<string, ReactNode> }) =>
    createElement(
      "div",
      null,
      Object.keys(panels ?? {}).map((key) => createElement("div", { key }, panels![key]))
    ),
}));

const { listShopsByOwner } = await import("../../src/lib/api/modparts/catalog");
const { default: ProfileTabs } = await import("../../src/features/profile/ProfileTabs");
const h = createElement;

afterEach(cleanup);

const shopRow = (id: string, label: string, status: string) => ({
  id,
  ownerId: "u1",
  platform: "xianyu",
  url: "https://example.com/" + id,
  label,
  status,
});

describe("R-13：店铺 status 过滤", () => {
  it("listShopsByOwner 丢弃 disabled，只回 active/缺省行", async () => {
    backend.rows = [shopRow("s1", "开启的店", "active"), shopRow("s2", "停用的店", "disabled")];
    const shops = await listShopsByOwner("u1");
    expect(shops.map((s) => s.id)).toEqual(["s1"]);

    render(h(ProfileTabs, { notes: [], likes: [], parts: [], shops, official: false }));
    expect(screen.getByText("开启的店")).toBeTruthy();
    expect(screen.queryByText("停用的店")).toBeNull();
  });
});

describe("R-13：官方认证徽章门控", () => {
  const activeShop = {
    id: "s1",
    ownerId: "u1",
    platform: "xianyu" as const,
    url: "https://example.com/s1",
    label: "开启的店",
    status: "active" as const,
  };

  it("非官方用户：不渲染「官方认证」", () => {
    render(h(ProfileTabs, { notes: [], likes: [], parts: [], shops: [activeShop], official: false }));
    expect(screen.queryByText("官方认证")).toBeNull();
  });

  it("官方用户：渲染「官方认证」", () => {
    render(h(ProfileTabs, { notes: [], likes: [], parts: [], shops: [activeShop], official: true }));
    expect(screen.getByText("官方认证")).toBeTruthy();
  });
});

describe("R-14：待复核店铺不渲染可点击外链", () => {
  const pending = {
    id: "s2",
    ownerId: "u1",
    platform: "taobao" as const,
    url: "https://example.com/pending",
    label: "待复核的店",
    status: "active" as const,
    needsReview: true,
  };
  const approved = {
    id: "s3",
    ownerId: "u1",
    platform: "xianyu" as const,
    url: "https://example.com/ok",
    label: "已复核的店",
    status: "active" as const,
    needsReview: false,
  };

  it("ProfileTabs：needsReview 行只显示「待复核」且无 href", () => {
    render(h(ProfileTabs, { notes: [], likes: [], parts: [], shops: [pending, approved], official: false }));
    const group = screen.getByRole("region", { name: "设计师店铺" });
    expect(group.querySelectorAll("li")).toHaveLength(2);
    expect(group.contains(screen.getByText("待复核的店"))).toBe(true);
    expect(group.contains(screen.getByText("已复核的店"))).toBe(true);
    expect(screen.queryByText("全部作品")).toBeNull();
    expect(screen.getByText("待复核")).toBeTruthy();
    const pendingLink = screen.queryByRole("link", { name: /待复核的店/ });
    expect(pendingLink).toBeNull();
    /* 已复核行仍是可点击外链（不误伤正常店铺） */
    const okLink = screen.getByRole("link", { name: /已复核的店/ });
    expect(okLink.getAttribute("href")).toBe("https://example.com/ok");
  });
});
