// @vitest-environment happy-dom
/**
 * 创作者卡片（Batch 03A）：/designers 与发现页设计师 tab 共用的核心组件。
 * 锁住产品规则：只展示现有 official 认证、最多 3 件代表作且不伪造、头像/昵称进主页、
 * 关注按钮独立于导航、长昵称/简介单行截断、compact 密度只隐藏代表作行。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DesignerEntryCard, { type CreatorCardDesigner } from "../../src/features/designers/DesignerEntryCard";
import type { ModPart } from "../../src/lib/types";

const h = createElement;

/* FollowButton 依赖 auth/toast/router；卡片测试只关心"关注是独立控件"，用最小替身。 */
vi.mock("../../src/features/profile/FollowButton", () => ({
  default: ({ profileUserId }: { profileUserId: string }) =>
    h("button", { type: "button", "data-uid": profileUserId }, "关注"),
}));

const mkPart = (id: string): ModPart => ({
  id,
  authorId: "u_creator",
  title: `作品 ${id}`,
  license: "online",
  kitIds: [],
  effectPhotos: [],
});

const mkDesigner = (over: Partial<CreatorCardDesigner> = {}): CreatorCardDesigner => ({
  id: "u_creator",
  handle: "creator",
  name: "创作者",
  worksCount: 3,
  official: false,
  works: [mkPart("p1"), mkPart("p2"), mkPart("p3")],
  ...over,
});

afterEach(cleanup);

describe("创作者卡片 · 身份与认证", () => {
  it("只展示服务端已有的 official 认证；普通创作者不出现认证", () => {
    const certified = render(h(DesignerEntryCard, { designer: mkDesigner({ official: true }) }));
    expect(certified.getByText("官方认证")).toBeTruthy();
    cleanup();
    const normal = render(h(DesignerEntryCard, { designer: mkDesigner() }));
    expect(normal.queryByText("官方认证")).toBeNull();
  });

  it("头像与昵称都进公开主页；没有 handle 时昵称降级为不可点文本", () => {
    const { container } = render(h(DesignerEntryCard, { designer: mkDesigner() }));
    const profileLinks = [...container.querySelectorAll("a")].filter(
      (a) => a.getAttribute("href") === "/u/creator"
    );
    // 头像 1 条 + 昵称 1 条
    expect(profileLinks).toHaveLength(2);
    expect(container.querySelector(".lm-designers__name")?.textContent).toBe("创作者");
    cleanup();

    const noHandle = render(h(DesignerEntryCard, { designer: mkDesigner({ handle: "" }) }));
    expect(noHandle.container.querySelector("a[href^='/u/']")).toBeNull();
    expect(noHandle.container.querySelector(".lm-designers__name")?.tagName).toBe("SPAN");
  });

  it("关注按钮独立交互：整卡不是链接，关注也不在链接里", () => {
    const { container } = render(h(DesignerEntryCard, { designer: mkDesigner() }));
    const article = container.querySelector("article.lm-designers__entry");
    expect(article).toBeTruthy();
    const follow = container.querySelector(".lm-designers__follow");
    expect(follow?.querySelector("button")).toBeTruthy();
    expect(follow?.closest("a")).toBeNull();
    expect(article?.querySelector(":scope > a")).toBeNull();
  });
});

describe("创作者卡片 · 代表作", () => {
  it("最多渲染 3 件，点图进改件详情，且 aria-label 带作品名", () => {
    const { container } = render(
      h(DesignerEntryCard, { designer: mkDesigner({ works: [mkPart("p1"), mkPart("p2"), mkPart("p3"), mkPart("p4")], worksCount: 4 }) })
    );
    const works = [...container.querySelectorAll("a.lm-designers__work")];
    expect(works).toHaveLength(3);
    expect(works.map((a) => a.getAttribute("href"))).toEqual(["/mod-parts/p1", "/mod-parts/p2", "/mod-parts/p3"]);
    expect(works[0].getAttribute("aria-label")).toBe("查看作品：作品 p1");
    expect(screen.getByText("4 件公开作品")).toBeTruthy();
  });

  it("1 / 2 件按实际数量渲染，不补假图；0 件不渲染代表作行", () => {
    const one = render(h(DesignerEntryCard, { designer: mkDesigner({ works: [mkPart("p1")], worksCount: 1 }) }));
    expect(one.container.querySelectorAll("a.lm-designers__work")).toHaveLength(1);
    cleanup();
    const two = render(
      h(DesignerEntryCard, { designer: mkDesigner({ works: [mkPart("p1"), mkPart("p2")], worksCount: 2 }) })
    );
    expect(two.container.querySelectorAll("a.lm-designers__work")).toHaveLength(2);
    cleanup();
    const zero = render(h(DesignerEntryCard, { designer: mkDesigner({ works: [], worksCount: 0 }) }));
    expect(zero.container.querySelector(".lm-designers__works")).toBeNull();
    expect(zero.getByText("0 件公开作品")).toBeTruthy();
    expect(zero.container.querySelectorAll("a.lm-designers__work")).toHaveLength(0);
  });
});

describe("创作者卡片 · 密度与截断", () => {
  it("compact 密度共享头像/昵称/认证/关注，但不渲染代表作行", () => {
    const { container } = render(h(DesignerEntryCard, { designer: mkDesigner({ official: true }), compact: true }));
    expect(container.querySelector(".lm-designers__entry--compact")).toBeTruthy();
    expect(container.querySelector(".lm-designers__works")).toBeNull();
    expect(container.querySelector(".lm-designers__follow button")).toBeTruthy();
    expect(screen.getByText("官方认证")).toBeTruthy();
  });

  it("长昵称与长简介使用单行截断类（不换行撑高卡片）", () => {
    const longName = "超长昵称的独立创作者工作室（E2E 截断验证用）";
    const longBio = "专注比例机甲的树脂改件开发，长期承接联名与量产打样，简介刻意写长用于验证单行截断。";
    const { container } = render(h(DesignerEntryCard, { designer: mkDesigner({ name: longName, bio: longBio }) }));
    const name = container.querySelector(".lm-designers__name");
    const bio = container.querySelector(".lm-designers__bio");
    expect(name?.classList.contains("lm-ellipsis-1")).toBe(true);
    expect(bio?.classList.contains("lm-ellipsis-1")).toBe(true);
    expect(bio?.textContent).toContain(longBio);
  });
});
