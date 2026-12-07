// @vitest-environment happy-dom
/**
 * useAuth 共享身份快照回归（2026-12-07 首屏性能批 + 第四轮竞态复审）。
 *
 * 钉住：
 *  ① 同页两个消费方只发一次身份请求；
 *  ② refresh() 绕过缓存；
 *  ③ A/B 切号、登出、旧请求迟到都不得把旧身份写回缓存/状态；
 *  ④ 并发 refresh 乱序完成只保留代次更大的结果。
 */
import { cleanup, renderHook, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const store: {
    isValid: boolean;
    record: { id: string } | null;
    token: string;
    onChange: (cb: () => void) => () => void;
  } = {
    isValid: true,
    record: { id: "u1" },
    token: "token-1",
    onChange: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  const state = {
    store,
    listeners,
    remoteBoot: vi.fn(async () => true),
    getCurrentUser: vi.fn(),
  };
  state.getCurrentUser.mockImplementation(async () =>
    store.isValid && store.record
      ? { id: store.record.id, name: store.record.id, handle: store.record.id }
      : null
  );
  return state;
});

vi.mock("@/lib/api/core", () => ({ remoteBoot: mocks.remoteBoot }));
vi.mock("@/lib/api/users", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ authStore: mocks.store }),
  sessionUserId: () => (mocks.store.isValid ? mocks.store.record?.id ?? null : null),
  persistedUserId: () => (mocks.store.isValid ? mocks.store.record?.id ?? null : null),
}));

const loadHook = async () => (await import("../../src/features/auth/useAuth")).useAuth;

function switchIdentity(id: string, token: string) {
  mocks.store.isValid = true;
  mocks.store.record = { id };
  mocks.store.token = token;
  for (const cb of mocks.listeners) cb();
}

function logout() {
  mocks.store.isValid = false;
  mocks.store.record = null;
  mocks.store.token = "";
  for (const cb of mocks.listeners) cb();
}

beforeEach(() => {
  vi.resetModules();
  mocks.remoteBoot.mockClear();
  mocks.getCurrentUser.mockClear();
  mocks.getCurrentUser.mockImplementation(async () =>
    mocks.store.isValid && mocks.store.record
      ? { id: mocks.store.record.id, name: mocks.store.record.id, handle: mocks.store.record.id }
      : null
  );
  mocks.listeners.clear();
  mocks.store.isValid = true;
  mocks.store.record = { id: "u1" };
  mocks.store.token = "token-1";
});

afterEach(() => cleanup());

describe("useAuth 共享身份快照", () => {
  it("同页两个消费方共享一次身份请求", async () => {
    const useAuth = await loadHook();
    const a = renderHook(() => useAuth());
    const b = renderHook(() => useAuth());
    await waitFor(() => expect(a.result.current.ready).toBe(true));
    await waitFor(() => expect(b.result.current.ready).toBe(true));
    expect(mocks.getCurrentUser).toHaveBeenCalledTimes(1);
  });

  it("refresh() 绕过缓存，强制重读", async () => {
    const useAuth = await loadHook();
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(mocks.getCurrentUser).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.refresh();
    });
    expect(mocks.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  it("A/B 切号：只保留新身份，旧身份不写缓存", async () => {
    const useAuth = await loadHook();
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.user?.id).toBe("u1"));

    await act(async () => switchIdentity("u2", "token-2"));
    await waitFor(() => expect(result.current.user?.id).toBe("u2"));

    cleanup();
    const again = renderHook(() => useAuth());
    await waitFor(() => expect(again.result.current.user?.id).toBe("u2"));
    /* 缓存键已是 u2，重挂不应再发请求 */
    expect(mocks.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  it("登出：状态清空且不把匿名结果写到上一身份缓存", async () => {
    const useAuth = await loadHook();
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.user?.id).toBe("u1"));

    await act(async () => logout());
    await waitFor(() => expect(result.current.isLoggedIn).toBe(false));
    expect(result.current.user).toBeNull();
    expect(result.current.loggedOut).toBe(true);
  });

  it("旧请求迟到：A 的响应不得覆盖 B 的状态与缓存", async () => {
    const pendingA = deferred<{ id: string; name: string; handle: string }>();
    mocks.getCurrentUser.mockReturnValueOnce(pendingA.promise);

    const useAuth = await loadHook();
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.ready).toBe(false));

    await act(async () => switchIdentity("u2", "token-2"));
    await waitFor(() => expect(result.current.user?.id).toBe("u2"));

    await act(async () => {
      pendingA.resolve({ id: "u1", name: "u1", handle: "u1" });
      await Promise.resolve();
    });
    expect(result.current.user?.id).toBe("u2");

    cleanup();
    const again = renderHook(() => useAuth());
    await waitFor(() => expect(again.result.current.user?.id).toBe("u2"));
  });

  it("并发 refresh 乱序完成：后发起的请求赢，缓存不倒退", async () => {
    const useAuth = await loadHook();
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.user?.id).toBe("u1"));

    const first = deferred<{ id: string; name: string; handle: string }>();
    const second = deferred<{ id: string; name: string; handle: string }>();
    mocks.getCurrentUser.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    act(() => {
      p1 = result.current.refresh();
      p2 = result.current.refresh();
    });
    await act(async () => {
      second.resolve({ id: "u1", name: "new", handle: "u1" });
      await p2;
      first.resolve({ id: "u1", name: "old", handle: "u1" });
      await p1;
    });
    expect(result.current.user?.name).toBe("new");

    cleanup();
    const again = renderHook(() => useAuth());
    await waitFor(() => expect(again.result.current.user?.name).toBe("new"));
  });
});
