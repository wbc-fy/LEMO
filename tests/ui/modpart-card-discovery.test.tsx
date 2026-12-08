// @vitest-environment happy-dom
/**
 * Batch 01 改件发现页：ModPartCard 的发现页变体是**局部变体**，
 * default 变体（搜索 / 喜欢 / 收藏 / 展柜 / 公开主页共用）的 DOM 必须原样不变，
 * 否则样式作用域再干净也算全站回归。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import ModPartCard from "../../src/features/modparts/ModPartCard";
import type { ModPart } from "../../src/lib/types";

const h = createElement;

const part: ModPart = {
  id: "mp_seed_1",
  authorId: "u_1",
  title: "MG 1/100 巴巴托斯 第六形态 头部改件",
  license: "online",
  kitIds: [],
  effectPhotos: [
    { filename: "a.jpg", url: "https://example.test/a.jpg", urlLg: "", urlFull: "" },
    { filename: "b.jpg", url: "https://example.test/b.jpg", urlLg: "", urlFull: "" },
  ],
  likeCount: 268,
  authorName: "阿澈的机库",
  authorOfficial: true,
};

afterEach(cleanup);

describe("ModPartCard 变体边界", () => {
  it("default：类型标签仍在作者行，不出现封面角标与头像", () => {
    const { container } = render(h(ModPartCard, { part, typeLabel: "3D 体验", showLikeCount: true }));
    const link = container.querySelector("a.lm-note");
    expect(link).toBeTruthy();
    expect(link!.getAttribute("href")).toBe("/mod-parts/mp_seed_1");
    expect(link!.className).toBe("lm-note");
    expect(container.querySelector(".lm-note__type")?.textContent).toBe("3D 体验");
    expect(container.querySelector(".lm-note__kind")).toBeNull();
    expect(container.querySelector(".lm-note__avatar")).toBeNull();
    expect(screen.getByLabelText("268 个赞")).toBeTruthy();
  });

  it("discovery：类型上封面角标、头像进作者行、标题两行截断", () => {
    const { container } = render(
      h(ModPartCard, { part, typeLabel: "3D 体验", showLikeCount: true, variant: "discovery" })
    );
    const link = container.querySelector("a.lm-note");
    expect(link!.className).toContain("lm-note--discovery");
    expect(container.querySelector(".lm-note__kind")?.textContent).toBe("3D 体验");
    expect(container.querySelector(".lm-note__avatar")).toBeTruthy();
    // 作者行不再重复类型标签（信息只在一处），点赞仍在
    expect(container.querySelector(".lm-note__type")).toBeNull();
    expect(screen.getByLabelText("268 个赞")).toBeTruthy();
    expect(container.querySelector(".lm-note__title")?.className).toContain("lm-ellipsis-2");
    // 多图仍给「2 图」角标
    expect(container.textContent).toContain("2 图");
  });

  it("discovery：无昵称回落「设计师」，点赞 0 也照实展示（不隐藏）", () => {
    const { container } = render(
      h(ModPartCard, {
        part: { ...part, authorName: "", likeCount: 0 },
        typeLabel: "图文展示",
        showLikeCount: true,
        variant: "discovery",
      })
    );
    expect(container.querySelector(".lm-note__name")?.textContent).toBe("设计师");
    expect(container.querySelector(".lm-note__like")?.textContent).toContain("0");
  });
});
