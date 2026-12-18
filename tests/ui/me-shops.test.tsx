// @vitest-environment happy-dom
/**
 * 我的店铺（/me/shops）：店主自建外链的写入口。
 * 锁住三件事：空态给出添加入口、停用/待复核状态如实显示、新增时链接自动补
 * https 并按归一化结果提交（与服务端 shopsguard 同口径的体验层）。
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listMyShops: vi.fn(),
  createShop: vi.fn(),
  updateShop: vi.fn(),
  deleteShop: vi.fn(),
}));

vi.mock("@/lib/api/modparts", () => api);
vi.mock("@/features/auth/useAuth", () => ({
  useAuth: () => ({
    user: { id: "u1", name: "朱雀流", handle: "suzaku" },
    loggedOut: false,
    ready: true,
    isRemote: true,
    refresh: async () => undefined,
  }),
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock("@/components/ui/TopBar", () => ({
  default: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));
/* 抽屉壳由 Radix 提供、另有专属交互测试；这里只验证页面逻辑，用同构壳替换。 */
vi.mock("@/components/ui/Sheet", () => ({
  default: ({ open, title, children }: { open: boolean; title?: string; children?: ReactNode }) =>
    open ? <section aria-label={title}>{children}</section> : null,
}));

import MyShopsPage from "@/app/me/shops/page";

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
});

describe("我的店铺", () => {
  it("空列表给出添加入口", async () => {
    api.listMyShops.mockResolvedValue([]);
    render(<MyShopsPage />);
    expect(await screen.findByText(/还没有店铺外链/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "添加第一个店铺" })).toBeTruthy();
  });

  it("如实显示待复核与已停用状态", async () => {
    api.listMyShops.mockResolvedValue([
      { id: "s1", ownerId: "u1", platform: "xianyu", url: "https://example.com/s1", label: "待审小店", status: "active", needsReview: true },
      { id: "s2", ownerId: "u1", platform: "taobao", url: "https://example.com/s2", label: "被停小店", status: "disabled", needsReview: false },
    ]);
    render(<MyShopsPage />);
    expect(await screen.findByText("待审小店")).toBeTruthy();
    expect(screen.getByText("待复核")).toBeTruthy();
    expect(screen.getByText("被停小店")).toBeTruthy();
    expect(screen.getByText("已停用")).toBeTruthy();
  });

  it("新增时只写域名会自动补 https，并按归一化结果提交", async () => {
    api.listMyShops.mockResolvedValue([]);
    api.createShop.mockResolvedValue({
      ok: true,
      data: {
        id: "s9", ownerId: "u1", platform: "xianyu",
        url: "https://shop.example.com", label: "", status: "active", needsReview: true,
      },
    });
    render(<MyShopsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "添加第一个店铺" }));
    fireEvent.change(await screen.findByLabelText("店铺链接"), { target: { value: "shop.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(api.createShop).toHaveBeenCalledWith("u1", {
      platform: "xianyu",
      url: "https://shop.example.com",
      label: "",
    }));
    expect(await screen.findByText("https://shop.example.com")).toBeTruthy();
  });

  it("非法链接在提交前被拦下，不调用接口", async () => {
    api.listMyShops.mockResolvedValue([]);
    render(<MyShopsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "添加第一个店铺" }));
    fireEvent.change(await screen.findByLabelText("店铺链接"), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(api.createShop).not.toHaveBeenCalled();
  });
});
