// @vitest-environment happy-dom
import { createElement, type MouseEvent, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CommunityGate from "@/features/edition/CommunityGate";
import type { Access } from "@/lib/api/international";

const api = vi.hoisted(() => ({
  owner: "user-a", account: vi.fn(), open: vi.fn(), check: vi.fn(),
}));
vi.mock("@/features/auth/useAuth", () => ({
  useAuth: () => ({ ready: true, isLoggedIn: true, user: { id: api.owner } }),
}));
vi.mock("@/lib/api/international", () => ({
  accountAction: api.account, openCommunity: api.open, checkOwner: api.check,
}));
vi.mock("@/components/ui/ActionDialog", () => ({ confirmAction: vi.fn() }));
vi.mock("@/components/ui/TopBar", () => ({ default: () => null }));
vi.mock("@/features/auth/LoginPrompt", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) =>
    createElement("a", { href, onClick: (event: MouseEvent<HTMLAnchorElement>) => event.preventDefault() }, children),
}));

const riskButton = "我已了解风险，继续";
const consentButton = "单独同意上述数据出境并继续";
const access = (accepted: boolean): Access => ({
  notice: {
    origin: "https://lemo67.net", recipient: "社区运营方", region: "测试地区",
    contact: "contact@example.invalid", rights: "请联系运营方", version: "1",
  },
  accepted, active: accepted, revision: "revision-1", reason: "",
});
const gate = (manage = false) => createElement(CommunityGate, { manage });

async function warning() {
  await screen.findByRole("heading", { name: "即将离开本站" });
  expect(document.body.textContent).toContain("lemo67.net");
  expect(document.body.textContent).toContain("访问该网站存在风险");
  expect(screen.queryByRole("button", { name: consentButton })).toBeNull();
  const cancel = screen.getByRole("link", { name: "取消，留在本站" });
  expect(cancel.getAttribute("href")).toBe("/me/settings");
  return screen.getByRole("button", { name: riskButton });
}

beforeEach(() => {
  vi.resetAllMocks();
  api.owner = "user-a";
  api.open.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

it("配对站展示同一运营者及实际接收范围，管理页与首次确认一致", async () => {
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", "1");
  api.account.mockResolvedValue(access(false));
  const page = render(gate());
  const risk = await warning();
  expect(document.body.textContent).toContain("两站均由 社区运营方 运营");
  expect(document.body.textContent).not.toContain("与本站无关");
  fireEvent.click(risk);
  await screen.findByRole("button", { name: consentButton });
  function checkNotice() {
    const text = document.body.textContent;
    expect(text).toContain("测试地区");
    expect(text).toContain("contact@example.invalid");
    expect(text).toContain("公开资料");
    expect(text).toContain("保留在国内，不迁入国际站");
    expect(text).not.toContain("主动查看历史私信");
  }
  checkNotice();
  page.unmount();
  render(gate(true));
  await screen.findByText("尚未同意当前版本");
  checkNotice();
  expect(api.open).not.toHaveBeenCalled();
});

it("已授权也必须明确确认风险，重新进入时上一次的确认不再生效", async () => {
  const state = access(true);
  api.account.mockResolvedValue(state);
  const page = render(gate());
  const button = await warning();
  expect(api.account).toHaveBeenCalledWith("user-a", "status");
  expect(api.open).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(api.open).toHaveBeenCalledWith("user-a", state, false, expect.any(Function)));
  expect(api.open).toHaveBeenCalledTimes(1);
  const current = api.open.mock.calls[0][3] as () => boolean;
  page.unmount();
  expect(current()).toBe(false);
  render(gate());
  await warning();
  expect(api.open).toHaveBeenCalledTimes(1);
});

it("确认风险不代表授权，未授权账号还须单独同意数据出境", async () => {
  const state = access(false);
  api.account.mockResolvedValue(state);
  render(gate());
  fireEvent.click(await warning());
  const consent = await screen.findByRole("button", { name: consentButton });
  expect(api.open).not.toHaveBeenCalled();
  expect(api.account.mock.calls.every(([, action]) => action === "status")).toBe(true);
  fireEvent.click(consent);
  await waitFor(() => expect(api.open).toHaveBeenCalledWith("user-a", state, true, expect.any(Function)));
  expect(api.open).toHaveBeenCalledTimes(1);
});

it("取消只返回设置，不签发凭证或进入对方网站", async () => {
  api.account.mockResolvedValue(access(true));
  render(gate());
  await warning();
  fireEvent.click(screen.getByRole("link", { name: "取消，留在本站" }));
  expect(api.account.mock.calls).toEqual([["user-a", "status"]]);
  expect(api.open).not.toHaveBeenCalled();
});

it("换号后不沿用此前的风险确认，即使新账号已授权也必须再次确认", async () => {
  api.account.mockResolvedValue(access(false));
  const page = render(gate());
  fireEvent.click(await warning());
  await screen.findByRole("button", { name: consentButton });
  api.owner = "user-b";
  const next = access(true);
  api.account.mockResolvedValue(next);
  page.rerender(gate());
  const button = await warning();
  expect(api.account).toHaveBeenCalledWith("user-b", "status");
  expect(api.open).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(api.open).toHaveBeenCalledWith("user-b", next, false, expect.any(Function)));
  expect(api.open).toHaveBeenCalledTimes(1);
});

it("管理授权只展示本地授权状态，不触发离站或换票", async () => {
  api.account.mockResolvedValue(access(true));
  render(gate(true));
  await screen.findByRole("button", { name: /撤回.*授权/ });
  expect(screen.queryByRole("heading", { name: "即将离开本站" })).toBeNull();
  expect(screen.queryByRole("button", { name: riskButton })).toBeNull();
  expect(screen.queryByRole("button", { name: consentButton })).toBeNull();
  expect(api.account.mock.calls).toEqual([["user-a", "status"]]);
  expect(api.open).not.toHaveBeenCalled();
});
