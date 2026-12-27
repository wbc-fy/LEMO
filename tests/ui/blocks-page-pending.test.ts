// @vitest-environment happy-dom
/**
 * /me/blocks 的待确认项（V3.1.2 + 复审）：
 * - 渲染层按 owner 校验 pending，B 不可能确认 A 的记录；
 * - A 的旧 confirm 结束时不得关闭 B 自己打开的弹层。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlockEntry } from "../../src/lib/types";

const mocks = vi.hoisted(() => ({
  store: {
    status: "ready" as string,
    items: [] as BlockEntry[],
    busyId: null as string | null,
    myId: "u_a" as string | null,
    retry: vi.fn(),
    unblock: vi.fn(),
  },
}));

vi.mock("@/features/blocks/useBlocks", () => ({ default: () => mocks.store }));
vi.mock("@/features/auth/useAuth", () => ({
  useAuth: () => ({
    user: null,
    ready: true,
    isLoggedIn: false,
    isRemote: false,
    loggedOut: true,
    refresh: async () => {},
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/me/blocks",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/config")>()),
  featureFlags: { privateMessages: false, userBlocks: true },
}));

const MyBlocksPage = (await import("../../src/app/me/blocks/page")).default;
const h = createElement;

const rowA: BlockEntry = {
  id: "a1",
  blockerId: "u_a",
  blockedId: "x",
  user: { id: "x", name: "A目标", handle: "hx" } as unknown as BlockEntry["user"],
};
const rowA2: BlockEntry = {
  id: "a2",
  blockerId: "u_a",
  blockedId: "z",
  user: { id: "z", name: "A目标2", handle: "hz" } as unknown as BlockEntry["user"],
};
const rowB: BlockEntry = { id: "b1", blockerId: "u_b", blockedId: "y", user: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const settle = async (fn: () => void) => {
  await act(async () => {
    fn();
    await Promise.resolve();
  });
};

beforeEach(() => {
  mocks.store.items = [rowA];
  mocks.store.myId = "u_a";
  mocks.store.busyId = null;
  mocks.store.unblock.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe("/me/blocks 待确认项身份校验", () => {
  it("A 的确认弹层打开时切到 B：弹层立即失效，B 无法确认 A 的记录", async () => {
    const { rerender } = render(h(MyBlocksPage));
    fireEvent.click(screen.getByText("解除"));
    await waitFor(() => expect(screen.getByText(/解除对/)).not.toBeNull());

    mocks.store.items = [rowB];
    mocks.store.myId = "u_b";
    rerender(h(MyBlocksPage));

    await waitFor(() => expect(screen.queryByText(/解除对/)).toBeNull());
    expect(screen.queryByText("解除拉黑")).toBeNull();
    mocks.store.unblock.mockClear();
  });

  it("A 的 confirm 在途时切 B：B 打开自己的弹层，A 结束后不得关闭 B 的弹层", async () => {
    const aPending = deferred<void>();
    mocks.store.unblock.mockReturnValueOnce(aPending.promise);
    const { rerender } = render(h(MyBlocksPage));

    fireEvent.click(screen.getByText("解除"));
    await waitFor(() => expect(screen.getByText(/解除对/)).not.toBeNull());
    fireEvent.click(screen.getByText("解除拉黑"));
    expect(mocks.store.unblock).toHaveBeenCalledWith(rowA);

    // 切到 B 并打开 B 自己的确认弹层
    mocks.store.items = [rowB];
    mocks.store.myId = "u_b";
    rerender(h(MyBlocksPage));
    await waitFor(() => expect(screen.queryByText(/解除对/)).toBeNull());

    fireEvent.click(screen.getByText("解除"));
    await waitFor(() => expect(screen.getByText(/解除对/)).not.toBeNull());

    // A 的旧 confirm 此刻结束
    await settle(() => aPending.resolve());
    expect(screen.queryByText(/解除对/)).not.toBeNull();
    expect(screen.getByText("解除拉黑")).not.toBeNull();
  });

  it("正常同账号：confirm 成功后关闭弹层", async () => {
    render(h(MyBlocksPage));
    fireEvent.click(screen.getByText("解除"));
    await waitFor(() => expect(screen.getByText(/解除对/)).not.toBeNull());

    fireEvent.click(screen.getByText("解除拉黑"));
    await waitFor(() => expect(screen.queryByText(/解除对/)).toBeNull());
    expect(mocks.store.unblock).toHaveBeenCalledWith(rowA);
  });

  it("同账号：旧 confirm 结束不得关闭后来打开的新弹层", async () => {
    mocks.store.items = [rowA, rowA2];
    const oldPending = deferred<void>();
    mocks.store.unblock.mockReturnValueOnce(oldPending.promise);
    render(h(MyBlocksPage));

    // 对第一行发起 confirm（在途），然后取消
    fireEvent.click(screen.getAllByText("解除")[0]);
    await waitFor(() => expect(screen.getByText(/解除对/)).not.toBeNull());
    fireEvent.click(screen.getByText("解除拉黑"));
    await settle(() => {});
    fireEvent.click(screen.getByText("取消"));
    await waitFor(() => expect(screen.queryByText(/解除对/)).toBeNull());

    // 打开第二行的弹层
    fireEvent.click(screen.getAllByText("解除")[1]);
    await waitFor(() => expect(screen.getByText(/解除对「A目标2」/)).not.toBeNull());

    // 第一行的旧 confirm 此刻结束：不得关闭第二行的弹层
    await settle(() => oldPending.resolve());
    expect(screen.getByText(/解除对「A目标2」/)).not.toBeNull();
  });
});
