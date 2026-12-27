// @vitest-environment happy-dom
/**
 * P2-E：回答依据的展示与正文 marker 关联。
 * - 无来源不占位；
 * - 默认只显示入口，展开后显示标题/章节/摘录/帮助入口；
 * - 正文 [S1] 可展开并定位对应来源；不存在的编号保持纯文本。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import AgentCitations from "../../src/features/agent/AgentCitations";
import AgentWelcome from "../../src/features/agent/AgentWelcome";
import AgentMessage from "../../src/features/agent/AgentMessage";
import type { CitationSource } from "../../src/lib/knowledge/citation-types";
import type { UiMessage } from "../../src/features/agent/agentStore";

vi.mock("../../src/features/agent/agentStore", () => ({
  useAgentStore: (selector: (state: { regenerate: () => void; streaming: boolean }) => unknown) =>
    selector({ regenerate: vi.fn(), streaming: false }),
}));

const h = createElement;

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

function citation(patch: Partial<CitationSource> = {}): CitationSource {
  return {
    marker: "S1",
    title: "发布笔记",
    section: "图片数量",
    excerpt: "单帖最多 9 张图。",
    href: "/help",
    sourceId: "docs/help/publish-note.md",
    ...patch,
  };
}

function message(patch: Partial<UiMessage> = {}): UiMessage {
  return {
    id: "m1",
    role: "assistant",
    content: "看 [S1] 和 [S2]，[S9] 不是本轮来源。",
    status: "done",
    tools: [],
    citations: [citation(), citation({ marker: "S2", title: "工具箱", section: "入口", excerpt: "工具箱在底部。" })],
    ...patch,
  };
}

describe("P2-E 回答依据", () => {
  it("无来源不渲染任何占位", () => {
    const { container } = render(h(AgentCitations, {
      baseId: "m1", citations: [], open: false, activeMarker: null, onToggle: () => {},
    }));
    expect(container.querySelector(".lm-agentcites")).toBeNull();
  });

  it("一条/多条来源：默认收起，展开后可见标题、章节、摘录与帮助入口", () => {
    const onToggle = vi.fn();
    const { rerender } = render(h(AgentCitations, {
      baseId: "m1", citations: [citation()], open: false, activeMarker: null, onToggle,
    }));
    expect(screen.getByRole("button", { name: /回答依据/ })).toBeTruthy();
    expect(screen.queryByText("发布笔记")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /回答依据/ }));
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(h(AgentCitations, {
      baseId: "m1",
      citations: [citation(), citation({ marker: "S2", title: "工具箱", section: "入口", excerpt: "工具箱在底部。" })],
      open: true,
      activeMarker: "S2",
      onToggle,
    }));
    expect(screen.getByText("发布笔记")).toBeTruthy();
    expect(screen.getByText("工具箱")).toBeTruthy();
    expect(screen.getByText("单帖最多 9 张图。")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "打开帮助页面" })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "打开帮助页面" })[0].getAttribute("href")).toBe("/help");
    expect(document.getElementById("lm-cite-m1-S2")?.className).toContain("lm-agentcites__item--active");
  });

  it("正文中的合法 marker 可关联来源；非本轮编号与普通方括号保持文本", async () => {
    render(h(AgentMessage, { msg: message() }));
    const s1 = screen.getByRole("button", { name: "查看来源 S1" });
    expect(screen.getByRole("button", { name: "查看来源 S2" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "查看来源 S9" })).toBeNull();
    fireEvent.click(s1);
    expect(screen.getByText("发布笔记")).toBeTruthy();
    expect(screen.getByText("单帖最多 9 张图。")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("展开回答依据后，站内链接在当前窗口打开并保留各自的路径", () => {
    const paths = ["/kits/bandai002304000", "/kits", "/mod-parts", "/help#tools"];
    render(h(AgentCitations, {
      baseId: "m1",
      citations: paths.map((href, i) => citation({ marker: "S" + (i + 1), href })),
      open: true, activeMarker: null, onToggle: vi.fn(),
    }));
    const links = screen.getAllByRole("link");
    expect(links.map(link => link.getAttribute("href"))).toEqual(paths);
    for (const link of links) expect(link.hasAttribute("target")).toBe(false);
  });

  it("长摘录在卡片内换行展示（不截断为调试字段）", () => {
    const long = "很长的帮助摘录。".repeat(120);
    render(h(AgentCitations, {
      baseId: "m1",
      citations: [citation({ excerpt: long })],
      open: true,
      activeMarker: null,
      onToggle: () => {},
    }));
    expect(screen.getByText(long)).toBeTruthy();
  });
});

it("小乐首页只展示选型和拼装话题，旧计算卡不再显示", () => {
  render(h(AgentWelcome));
  expect(screen.getByText("第一盒模型")).toBeTruthy();
  expect(screen.queryByText(/工具箱|稀释|算比例|查颜色/)).toBeNull();
  const kit = citation({title:"HGCE 自由高达",sourceId:"kits/bandai002304000",href:"/kits/bandai002304000",section:"小乐推荐",excerpt:"万代 · HGCE 自由高达 · HG · 1/144"});
  render(h(AgentMessage,{msg:message({citations:[kit],tools:[{name:"calculate_scale",result:{}}]})}));
  expect(screen.getByRole("link",{name:/查看这款模型/}).getAttribute("href")).toBe(kit.href);
  expect(screen.queryByText("比例换算")).toBeNull();
});

it("站内评论跳转到原讨论楼层，跨款链接和外域地址不能冒充站内原文", () => {
  const href = "/kits/cnmodel00000026";
  const original = href + "#comment-cmt_abc";
  render(h(AgentCitations, {
    baseId: "m1", open: true, activeMarker: null, onToggle: vi.fn(),
    citations: [citation({ href, sourceId: href.slice(1), reviewLinks: [
      original, "/kits/cnmodel00000027#comment-cmt_other", "//example.com/#comment-cmt_fake"
    ] })],
  }));
  const links = screen.getAllByRole("link", { name: /查看站内评论/ });
  expect(links).toHaveLength(1);
  expect(links[0].getAttribute("href")).toBe(original);
  expect(links[0].getAttribute("target")).toBeNull();
});
