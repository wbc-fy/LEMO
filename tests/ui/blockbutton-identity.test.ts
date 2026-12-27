// @vitest-environment happy-dom
/**
 * BlockButton 会话绑定（V3.1.2 + 复审）：
 * - 换号 / 换目标后进入未知态：查询返回前禁止操作；
 * - 旧状态查询不得覆盖后续写操作，也不得污染新目标；
 * - 换号后旧请求的成功/失败不作用于新会话。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: {
    user: { id: "u_a" } as { id: string } | null,
    loggedOut: false,
    ready: true,
    isLoggedIn: true,
    isRemote: true,
  },
  toastShow: vi.fn(),
  getMyBlockOn: vi.fn(),
  blockUser: vi.fn(),
  unblockUser: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/features/auth/useAuth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: mocks.toastShow }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lib/api", () => ({
  getMyBlockOn: mocks.getMyBlockOn,
  blockUser: mocks.blockUser,
  unblockUser: mocks.unblockUser,
}));
vi.mock("@/lib/config", () => ({ featureFlags: { privateMessages: false, userBlocks: true } }));

const BlockButton = (await import("../../src/features/messages/BlockButton")).default;
const h = createElement;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const element = (profileUserId = "peer") =>
  h(BlockButton, { profileUserId, displayName: "对方" });

const settle = async (fn: () => void) => {
  await act(async () => {
    fn();
    await Promise.resolve();
  });
};

beforeEach(() => {
  mocks.auth.user = { id: "u_a" };
  mocks.toastShow.mockReset();
  mocks.getMyBlockOn.mockReset();
  mocks.blockUser.mockReset();
  mocks.unblockUser.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("BlockButton 会话与目标绑定", () => {
  it("同一账号：解除成功 → 提示成功、按钮回到「拉黑」", async () => {
    mocks.getMyBlockOn.mockResolvedValue(true);
    const pending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(pending.promise);
    render(element());

    await waitFor(() => expect(screen.getByText("已拉黑")).not.toBeNull());
    fireEvent.click(screen.getByText("已拉黑"));
    expect(mocks.unblockUser).toHaveBeenCalledWith("peer", "u_a");

    await settle(() => pending.resolve());
    await waitFor(() => expect(mocks.toastShow).toHaveBeenCalledWith("已解除拉黑", "success"));
    await waitFor(() => expect(screen.getByText("拉黑")).not.toBeNull());
  });

  it("A 已拉黑 / B 未拉黑：切换后延迟状态查询期间按钮不可操作", async () => {
    mocks.getMyBlockOn.mockResolvedValueOnce(true);
    const { rerender } = render(element());
    await waitFor(() => expect(screen.getByText("已拉黑")).not.toBeNull());

    const bQuery = deferred<boolean>();
    mocks.getMyBlockOn.mockReturnValueOnce(bQuery.promise);
    mocks.auth.user = { id: "u_b" };
    rerender(element());

    // 未知态：显示 … 且禁用；点击不得触发任何写操作
    await waitFor(() => expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByRole("button").textContent).toContain("…");
    fireEvent.click(screen.getByRole("button"));
    expect(mocks.blockUser).not.toHaveBeenCalled();
    expect(mocks.unblockUser).not.toHaveBeenCalled();

    await settle(() => bQuery.resolve(false));
    await waitFor(() => expect(screen.getByText("拉黑")).not.toBeNull());
    fireEvent.click(screen.getByText("拉黑"));
    expect(mocks.blockUser).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("取消"));
    expect(mocks.blockUser).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("拉黑"));
    fireEvent.click(screen.getByText("确认拉黑"));
    expect(mocks.blockUser).toHaveBeenCalledWith("peer", "u_b");
  });

  it("同账号切换 profileUserId：旧目标的查询结果不污染新目标", async () => {
    const oldQuery = deferred<boolean>();
    mocks.getMyBlockOn.mockReturnValueOnce(oldQuery.promise);
    const { rerender } = render(element("peer1"));
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true); // 旧目标查询中

    const newQuery = deferred<boolean>();
    mocks.getMyBlockOn.mockReturnValueOnce(newQuery.promise);
    rerender(element("peer2"));

    await settle(() => newQuery.resolve(false));
    await waitFor(() => expect(screen.getByText("拉黑")).not.toBeNull());

    // 旧目标此刻才返回「已拉黑」——不得翻转新目标按钮
    await settle(() => oldQuery.resolve(true));
    await waitFor(() => expect(screen.getByText("拉黑")).not.toBeNull());
    expect(screen.queryByText("已拉黑")).toBeNull();
  });

  it("换号后在途请求失败 → 不弹错、不回滚到新会话", async () => {
    mocks.getMyBlockOn.mockResolvedValue(true);
    const pending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(pending.promise);
    const { rerender } = render(element());
    await waitFor(() => expect(screen.getByText("已拉黑")).not.toBeNull());
    fireEvent.click(screen.getByText("已拉黑"));

    mocks.auth.user = { id: "u_b" };
    rerender(element());

    await settle(() => pending.reject(Object.assign(new Error("500"), { status: 500 })));
    await waitFor(() => expect(mocks.toastShow).not.toHaveBeenCalled());
  });

  it("换号后在途请求成功 → 不给新会话弹旧账号的成功提示", async () => {
    mocks.getMyBlockOn.mockResolvedValue(true);
    const pending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(pending.promise);
    const { rerender } = render(element());
    await waitFor(() => expect(screen.getByText("已拉黑")).not.toBeNull());
    fireEvent.click(screen.getByText("已拉黑"));

    mocks.auth.user = { id: "u_b" };
    rerender(element());

    await settle(() => pending.resolve());
    await waitFor(() => expect(mocks.toastShow).not.toHaveBeenCalledWith("已解除拉黑", "success"));
  });

  it("游客：按钮可点 → 跳登录（不被关系态 loading 禁用）", async () => {
    mocks.auth.user = null;
    mocks.auth.isLoggedIn = false;
    mocks.auth.isRemote = true;
    mocks.auth.ready = true;
    render(element());

    const button = screen.getByRole("button") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(mocks.push).toHaveBeenCalledWith("/login");
    expect(mocks.toastShow).not.toHaveBeenCalled();
  });

  it("离线：按钮可点 → 给 info 提示，不跳转", async () => {
    mocks.auth.user = null;
    mocks.auth.isLoggedIn = false;
    mocks.auth.isRemote = false;
    mocks.auth.ready = true;
    render(element());

    const button = screen.getByRole("button") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(mocks.toastShow).toHaveBeenCalledWith("离线时无法修改黑名单", "info");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("认证初始化：按钮禁用且点击无副作用", async () => {
    mocks.auth.user = null;
    mocks.auth.isLoggedIn = false;
    mocks.auth.isRemote = false;
    mocks.auth.ready = false;
    render(element());

    const button = screen.getByRole("button") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.toastShow).not.toHaveBeenCalled();
    expect(mocks.blockUser).not.toHaveBeenCalled();
  });
});
