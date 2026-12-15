// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ModelNews from "../../src/features/feed/ModelNews";
import { mockKits } from "../../src/lib/mock/modparts";

beforeEach(() => {
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:false}));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("资讯按日期倒序，附原始发布页并可筛选到关联型号", () => {
  const { container } = render(createElement(ModelNews));
  const dates = Array.from(container.querySelectorAll("time"), node => node.dateTime);
  expect(dates.length).toBeGreaterThan(0);
  expect(dates).toEqual([...dates].sort().reverse());
  const sources = screen.getAllByRole("link", { name: /查看品牌原文/ });
  expect(sources).toHaveLength(dates.length);
  for (const link of sources) expect(link.getAttribute("href")).toMatch(/^https:\/\/www\.sina\.cn\/news\/detail\/\d+\.html$/);
  for (const link of screen.getAllByRole("link", { name: /查看型号/ }))
    expect(mockKits.some(kit => link.getAttribute("href") === "/kits/" + kit.id)).toBe(true);
  fireEvent.click(screen.getByRole("tab", { name: "出货" }));
  expect(screen.getByText(/红莲 Padma 开启补款/)).toBeTruthy();
  expect(screen.queryByText(/因普塔亮相/)).toBeNull();
});

it("采集稿增量合并，已编写的同一原帖优先", async () => {
  const post = {date:"2026-12-12",topic:"新品",brand:"和模线",title:"新增模型预告",summary:"",source:"1234567890123456"};
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:true,json:async()=>({news:[post,{...post,source:"5374924396957450",title:"重复原帖"}]})}));
  render(createElement(ModelNews));
  expect(await screen.findByText("新增模型预告")).toBeTruthy();
  expect(screen.queryByText("重复原帖")).toBeNull();
  expect(screen.getByText(/因普塔亮相/)).toBeTruthy();
});
