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
import ModPartDiscoverySkeleton from "../../src/features/modparts/ModPartDiscoverySkeleton";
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
  /* 默认夹具是可在线预览的 3D 作品（Batch 02C：只有 canPreviewModPart 通过才上「3D 体验」角标） */
  glbKey: "mods/seed-1.glb",
  likeCount: 268,
  authorName: "阿澈的机库",
  authorOfficial: true,
};

afterEach(cleanup);

describe("ModPartCard 变体边界", () => {  it("default：类型标签仍在作者行，不出现封面角标与头像", () => {
    const { container } = render(h(ModPartCard, { part, typeLabel: "3D 体验", showLikeCount: true }));
    const link = container.querySelector("a.lm-note");
    expect(link).toBeTruthy();
    expect(link!.getAttribute("href")).toBe("/mod-parts/mp_seed_1");
    expect(link!.className).toBe("lm-note");
    expect(container.querySelector(".lm-note__type")?.textContent).toBe("3D 体验");
    expect(container.querySelector(".lm-note__kind")).toBeNull();
    expect(container.querySelector(".lm-note__avatar")).toBeNull();
    expect(screen.getByLabelText("268 个赞")).toBeTruthy();
    // 无障碍名带类型（aria-label 会覆盖链接内可读文本，不写读屏器就听不到）
    expect(link!.getAttribute("aria-label")).toBe("查看改件：MG 1/100 巴巴托斯 第六形态 头部改件（3D 体验）");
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

  it("发现页只展示真实分件数，展柜匹配独立强调", () => {
    const { container } = render(h(ModPartCard, {
      part: { ...part, category: "机娘", pieceCount: 6 }, fit: "展柜适配 · 甲", variant: "discovery",
    }));
    expect(container.querySelector(".lm-part-pieces")?.textContent).toBe("6 个分件");
    expect(container.querySelector(".lm-part-label")?.textContent).toBe("机娘");
    expect(container.querySelector(".lm-kit-spec[data-owned]")?.textContent).toContain("展柜适配 · 甲");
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

  it("无 typeLabel 时无障碍名不带空括号（搜索页等调用点可能不传）", () => {
    const { container } = render(h(ModPartCard, { part, showLikeCount: true, variant: "discovery" }));
    expect(container.querySelector("a.lm-note")!.getAttribute("aria-label")).toBe(
      "查看改件：MG 1/100 巴巴托斯 第六形态 头部改件"
    );
  });
});

describe("ModPartCard 发现页角标降噪（Batch 02C）", () => {
  /** 角标是否存在：封面类型角标 vs 多图数量角标 */
  const kindBadge = (container: HTMLElement) => container.querySelector(".lm-note__kind");
  const badgeCount = (container: HTMLElement) => container.querySelectorAll(".lm-corner-badge").length;

  it("普通图文作品不再显示「图文展示」角标，但读屏语义仍保留", () => {
    const { container } = render(
      h(ModPartCard, { part: { ...part, glbKey: undefined }, typeLabel: "图文展示", variant: "discovery" })
    );
    expect(kindBadge(container)).toBeNull();
    // 只有多图角标（此夹具 2 张图），没有类型角标
    expect(badgeCount(container)).toBe(1);
    expect(container.querySelector("a.lm-note")!.getAttribute("aria-label")).toContain("（图文展示）");
  });

  it("可预览的 3D 作品保留轻量「3D 体验」角标", () => {
    const { container } = render(
      h(ModPartCard, {
        part: { ...part, glbKey: "mods/part-1.glb" },
        typeLabel: "3D 体验",
        variant: "discovery",
      })
    );
    expect(kindBadge(container)?.textContent).toBe("3D 体验");
  });

  it("加工中/失败模型不得误标：canPreviewModPart 不通过就不上角标", () => {
    // 票据路径 + 没加工完成（无 processedKey、pieces=0）：列表判据为不可预览
    const processing = { ...part, glbKey: "mods/ticket-abc/model.glb", pieceCount: 0, processedKey: "" };
    const a = render(
      h(ModPartCard, { part: processing, typeLabel: "3D 体验", variant: "discovery" })
    ).container;
    expect(kindBadge(a)).toBeNull();
    // 即使调用方误传「3D 体验」，卡片自己的统一判据也不会放行
    expect(a.querySelector("a.lm-note")!.getAttribute("aria-label")).toContain("（3D 体验）");
  });

  it("票据路径但 worker 已回写 processedKey / pieces>0 → 视为可预览", () => {
    const done = { ...part, glbKey: "mods/ticket-abc/model.glb", processedKey: "mods/out.glb", pieceCount: 0 };
    const byKey = render(h(ModPartCard, { part: done, typeLabel: "3D 体验", variant: "discovery" })).container;
    expect(kindBadge(byKey)?.textContent).toBe("3D 体验");

    const byPieces = render(
      h(ModPartCard, {
        part: { ...part, glbKey: "mods/ticket-abc/model.glb", pieceCount: 12 },
        typeLabel: "3D 体验",
        variant: "discovery",
      })
    ).container;
    expect(kindBadge(byPieces)?.textContent).toBe("3D 体验");
  });

  it("多图数量只在 >1 时显示", () => {
    const single = render(
      h(ModPartCard, {
        part: { ...part, glbKey: undefined, effectPhotos: part.effectPhotos.slice(0, 1) },
        typeLabel: "图文展示",
        variant: "discovery",
      })
    ).container;
    expect(single.textContent).not.toContain("图");
    expect(single.querySelector(".lm-corner-badge .lm-badge--neutral")).toBeNull();

    const multi = render(
      h(ModPartCard, {
        part: {
          ...part,
          glbKey: undefined,
          effectPhotos: [...part.effectPhotos, { filename: "c.jpg", url: "", urlLg: "", urlFull: "" }],
        },
        typeLabel: "图文展示",
        variant: "discovery",
      })
    ).container;
    expect(multi.querySelector(".lm-corner-badge .lm-badge--neutral")?.textContent).toBe("3 图");
  });

  it("其他页面（default 变体）不受角标降噪影响：类型仍在作者行、封面无角标", () => {
    const { container } = render(
      h(ModPartCard, { part: { ...part, glbKey: "mods/part-1.glb" }, typeLabel: "3D 体验", showLikeCount: true })
    );
    expect(kindBadge(container)).toBeNull();
    expect(container.querySelector(".lm-note__type")?.textContent).toBe("3D 体验");
    expect(container.querySelector(".lm-note__avatar")).toBeNull();
  });
});

describe("ModPartDiscoverySkeleton 契约", () => {
  it("不替换为通用 SkeletonCard：自带 4 张响应式骨架，网格壳与正式列表一致", () => {
    const { container } = render(h(ModPartDiscoverySkeleton, { count: 4 }));
    const grid = container.querySelector(".lm-discovery__grid");
    expect(grid).toBeTruthy();
    expect(grid!.getAttribute("aria-busy")).toBe("true");
    expect(grid!.getAttribute("aria-label")).toBe("内容加载中");
    expect(container.querySelectorAll(".lm-discovery__skel")).toHaveLength(4);
    // 每张 = 封面 + 标题两行 + 作者行（头像 / 昵称 / 点赞）
    expect(container.querySelectorAll(".lm-discovery__skel-cover")).toHaveLength(4);
    expect(container.querySelectorAll(".lm-discovery__skel-avatar")).toHaveLength(4);
    expect(container.querySelectorAll(".lm-discovery__skel-like")).toHaveLength(4);
    // 发现页使用带作者行的专用骨架。
    expect(container.querySelector(".lm-card")).toBeNull();
  });
});

it("没有效果图或模型文件时用适配信息替代空封面，不承诺下载", () => {
  const { container } = render(h(ModPartCard, {
    part: { ...part, glbKey: undefined, effectPhotos: [], fitText: "测试机体", license: "original" },
  }));
  expect(container.querySelector(".lm-part-sheet")?.textContent).toContain("测试机体");
  expect(container.textContent).not.toContain("可下载原始档");
});
