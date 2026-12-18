// @vitest-environment happy-dom
/**
 * 作品商品链接入口（PartBuyEntry）：待复核不渲染 href（R-14 同口径），
 * 已核准渲染站外链接并带 jump 信标；说明为空时副标题回落域名。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const events = vi.hoisted(() => ({ reportModEvent: vi.fn() }));
vi.mock("@/lib/api/modparts", () => ({ reportModEvent: events.reportModEvent }));

import { PartBuyEntry } from "@/features/modparts/PartBuyEntry";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PartBuyEntry", () => {
  it("待复核：只显示「待复核」，不渲染可点击外链", () => {
    render(<PartBuyEntry partId="p1" url="https://shop.example.com/item" pending />);
    expect(screen.getByText("待复核")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("已核准：渲染站外链接并在点击时上报 jump", () => {
    render(<PartBuyEntry partId="p1" url="https://shop.example.com/item" label="淘宝现货" host="shop.example.com" />);
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("https://shop.example.com/item");
    expect(link.getAttribute("rel")).toContain("noopener");
    fireEvent.click(link);
    expect(events.reportModEvent).toHaveBeenCalledWith("p1", "jump", "https://shop.example.com/item");
    expect(screen.getByText("淘宝现货")).toBeTruthy();
  });
});
