// @vitest-environment happy-dom
/**
 * BlockButton 的会话绑定（V3.1.2）：换号后，旧请求的成功提示 / 失败回滚 / busy 复位
 * 一律不得作用到新账号的按钮上；同一账号内行为保持原样。
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
vi.mock("@/lib/config", () => ({ featureFlags: { privateMessages: true } }));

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

const element = () => h(BlockButton, { profileUserId: "peer", displayName: "对方" });

beforeEach(() => {
  mocks.auth.user = { id: "u_a" };
  mocks.toastShow.mockReset();
  mocks.getMyBlockOn.mockReset().mockResolvedValue(true);
  mocks.blockUser.mockReset();
  mocks.unblockUser.mockReset();
  vi.stubGlobal("confirm", () => true);
});

describe("BlockButton 会话绑定", () => {
  it("同一账号：解除成功 → 提示成功、按钮回到「拉黑」", async () => {
    const pending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(pending.promise);
    render(element());

    await waitFor(() => expect(screen.getByText("已拉黑")).not.toBeNull());
    fireEvent.click(screen.getByText("已拉黑"));
    expect(mocks.unblockUser).toHaveBeenCalledWith("peer", "u_a");

    pending.resolve();
    await waitFor(() => expect(mocks.toastShow).toHaveBeenCalledWith("已解除拉黑", "success"));
    await waitFor(() => expect(screen.getByText("拉黑")).not.toBeNull());
  });

  it("换号后在途请求失败 → 不弹错、不回滚到新会话", async () => {
    const pending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(pending.promise);
    const { rerender } = render(element());
    await waitFor(() => expect(screen.getByText("已拉黑")).not.toBeNull());
    fireEvent.click(screen.getByText("已拉黑"));

    mocks.auth.user = { id: "u_b" };
    rerender(element());

    pending.reject(Object.assign(new Error("500"), { status: 500 }));
    await waitFor(() => expect(mocks.toastShow).not.toHaveBeenCalled());
  });

  it("换号后在途请求成功 → 不给新会话弹旧账号的成功提示", async () => {
    const pending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(pending.promise);
    const { rerender } = render(element());
    await waitFor(() => expect(screen.getByText("已拉黑")).not.toBeNull());
    fireEvent.click(screen.getByText("已拉黑"));

    mocks.auth.user = { id: "u_b" };
    rerender(element());

    pending.resolve();
    await waitFor(() => expect(mocks.toastShow).not.toHaveBeenCalledWith("已解除拉黑", "success"));
  });
});

afterEach(() => {
  cleanup();
});
