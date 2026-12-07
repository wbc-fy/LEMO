// @vitest-environment happy-dom
/**
 * useAuth 共享身份快照回归（2026-12-07 首屏性能批）。
 *
 * 背景：首页同时挂 TopNavActions 与 MessagesBadge 两个 useAuth，旧实现各自跑
 * remoteBoot → getCurrentUser → /api/lemo/self-flags；登录态首屏实测因此多一条
 * 完全重复的 self-flags 请求。修复后同一会话键共享在途请求并缓存 5s。
 *
 * 本测试钉住两点：① 同页两个消费方只发一次身份请求；② refresh() 仍绕过缓存。
 */
import { cleanup, renderHook, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  remoteBoot: vi.fn(async () => true),
  getCurrentUser: vi.fn(async () => ({ id: "u1", name: "小乐", handle: "suzaku" })),
  onChange: vi.fn(() => () => {}),
}));

vi.mock("@/lib/api/core", () => ({ remoteBoot: mocks.remoteBoot }));
vi.mock("@/lib/api/users", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({
    authStore: {
      isValid: true,
      record: { id: "u1" },
      token: "token-1",
      onChange: mocks.onChange,
    },
  }),
  sessionUserId: () => "u1",
  persistedUserId: () => "u1",
}));

const loadHook = async () => {
  const mod = await import("../../src/features/auth/useAuth");
  return mod.useAuth;
};

beforeEach(() => {
  vi.resetModules();
  mocks.remoteBoot.mockClear();
  mocks.getCurrentUser.mockClear();
});

afterEach(() => cleanup());

describe("useAuth 共享身份快照", () => {
  it("同页两个消费方共享一次身份请求（self-flags 不再重复）", async () => {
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
});
