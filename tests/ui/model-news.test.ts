// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import ModelNews from "../../src/features/feed/ModelNews";
import { mockKits } from "../../src/lib/mock/modparts";

afterEach(cleanup);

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
