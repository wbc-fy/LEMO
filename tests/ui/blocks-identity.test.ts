// @vitest-environment happy-dom
/**
 * 身份隔离的组件级回归（V3.1.2 + 复审）：
 *   ① 换号瞬间先清空旧账号的私密列表，再显示新账号数据；
 *   ② 旧账号的在途解除失败不污染新账号列表、不弹错、不残留 busy；
 *   ③ B 开始新操作后，A 的旧请求结束不得清除 B 的 busy；
 *   ④ unblock 拒绝不属于当前身份的行。
 * 所有 deferred 都在 act 内结算，再断言状态，避免"未刷新就通过"的假绿。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlockEntry } from "../../src/lib/types";

const mocks = vi.hoisted(() => ({
  auth: {
    user: { id: "u_a" } as { id: string } | null,
    loggedOut: false,
    ready: true,
    isLoggedIn: true,
    isRemote: true,
  },
  toastShow: vi.fn(),
  getMyBlocksStrict: vi.fn(),
  unblockUser: vi.fn(),
}));

vi.mock("@/features/auth/useAuth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: mocks.toastShow }) }));
vi.mock("@/lib/api", () => ({
  getMyBlocksStrict: mocks.getMyBlocksStrict,
  unblockUser: mocks.unblockUser,
}));

const useBlocks = (await import("../../src/features/blocks/useBlocks")).default;
const h = createElement;

const rowA: BlockEntry = { id: "a1", blockerId: "u_a", blockedId: "x", user: null };
const rowB: BlockEntry = { id: "b1", blockerId: "u_b", blockedId: "y", user: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const settle = async (fn: () => void) => {
  await act(async () => {
    fn();
    await Promise.resolve();
  });
};

function Probe() {
  const { status, items, busyId, unblock } = useBlocks();
  return h(
    "div",
    null,
    h("span", { "data-testid": "status" }, status),
    h("span", { "data-testid": "ids" }, items.map((item) => item.id).join(",")),
    h("span", { "data-testid": "busy" }, busyId ?? ""),
    h("button", { type: "button", onClick: () => void unblock(items[0]) }, "unblock"),
  );
}

beforeEach(() => {
  mocks.auth.user = { id: "u_a" };
  mocks.toastShow.mockReset();
  mocks.getMyBlocksStrict.mockReset();
  mocks.unblockUser.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("useBlocks 身份隔离", () => {
  it("换号：旧列表立即清空，新账号数据到达后才显示", async () => {
    mocks.getMyBlocksStrict.mockResolvedValueOnce([rowA]);
    const { rerender } = render(h(Probe));
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("a1"));

    const bPending = deferred<BlockEntry[]>();
    mocks.getMyBlocksStrict.mockReturnValueOnce(bPending.promise);
    mocks.auth.user = { id: "u_b" };
    rerender(h(Probe));

    await settle(() => {});
    expect(screen.getByTestId("ids").textContent).toBe("");
    expect(screen.getByTestId("status").textContent).toBe("loading");

    await settle(() => bPending.resolve([rowB]));
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("b1"));
  });

  it("A 的在途解除失败后：B 的列表不被回滚污染，不弹错，busy 不残留", async () => {
    mocks.getMyBlocksStrict.mockResolvedValueOnce([rowA]);
    const { rerender } = render(h(Probe));
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("a1"));

    const pending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(pending.promise);
    fireEvent.click(screen.getByText("unblock"));
    expect(mocks.unblockUser).toHaveBeenCalledWith("x", "u_a");
    await settle(() => {});
    expect(screen.getByTestId("ids").textContent).toBe(""); // 乐观移除

    mocks.getMyBlocksStrict.mockResolvedValueOnce([rowB]);
    mocks.auth.user = { id: "u_b" };
    rerender(h(Probe));
    await settle(() => {});
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("b1"));

    await settle(() => pending.reject(Object.assign(new Error("500"), { status: 500 })));
    expect(screen.getByTestId("ids").textContent).toBe("b1");
    expect(screen.getByTestId("busy").textContent).toBe("");
    expect(mocks.toastShow).not.toHaveBeenCalled();
  });

  it("B 开始新操作后，A 的旧请求结束不得清除 B 的 busy", async () => {
    mocks.getMyBlocksStrict.mockResolvedValueOnce([rowA]);
    const { rerender } = render(h(Probe));
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("a1"));

    const aPending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(aPending.promise);
    fireEvent.click(screen.getByText("unblock"));
    await settle(() => {});

    mocks.getMyBlocksStrict.mockResolvedValueOnce([rowB]);
    mocks.auth.user = { id: "u_b" };
    rerender(h(Probe));
    await settle(() => {});
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("b1"));

    // B 开始自己的解除
    const bPending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(bPending.promise);
    fireEvent.click(screen.getByText("unblock"));
    await settle(() => {});
    expect(screen.getByTestId("busy").textContent).toBe("b1");

    // A 的旧请求此刻才结束：B 的 busy 必须还在
    await settle(() => aPending.reject(Object.assign(new Error("旧请求失败"), { status: 500 })));
    expect(screen.getByTestId("busy").textContent).toBe("b1");
    expect(screen.getByTestId("ids").textContent).toBe("");

    await settle(() => bPending.resolve());
    await waitFor(() => expect(screen.getByTestId("busy").textContent).toBe(""));
  });

  it("拒绝不属于当前身份的行（B 的会话不执行 A 的行）", async () => {
    mocks.auth.user = { id: "u_b" };
    mocks.getMyBlocksStrict.mockResolvedValueOnce([]);
    let captured: ((row: BlockEntry) => Promise<void>) | undefined;
    function Grab() {
      captured = useBlocks().unblock;
      return null;
    }
    render(h(Grab));
    await waitFor(() => expect(captured).toBeDefined());

    await act(async () => {
      await captured!(rowA);
    });
    expect(mocks.unblockUser).not.toHaveBeenCalled();
  });

  it("同一账号下解除失败仍按原语义回滚并提示", async () => {
    mocks.getMyBlocksStrict.mockResolvedValueOnce([rowA]);
    render(h(Probe));
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("a1"));

    const pending = deferred<void>();
    mocks.unblockUser.mockReturnValueOnce(pending.promise);
    fireEvent.click(screen.getByText("unblock"));
    await settle(() => {});
    expect(screen.getByTestId("ids").textContent).toBe("");

    await settle(() => pending.reject(Object.assign(new Error("删除失败"), { status: 500 })));
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("a1")); // 回滚
    expect(mocks.toastShow).toHaveBeenCalledWith("删除失败", "error");
  });
});
