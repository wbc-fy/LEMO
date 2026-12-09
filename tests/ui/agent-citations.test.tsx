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
    indexVersion: "idx2.test",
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
