/**
 * 身份变化瞬间的中间态（V3.1.1）：换人后旧 user 必须立刻消失，
 * 否则消费方仍按旧 myId 渲染私密列表/弹层，网络越慢窗口越长。
 */
import { describe, expect, it } from "vitest";
import { clearedForIdentityChange, type AuthSnapshot } from "../../src/features/auth/authTransition";

const signedIn: AuthSnapshot = {
  user: { id: "u_a" } as unknown as AuthSnapshot["user"],
  isLoggedIn: true,
  isRemote: true,
  loggedOut: false,
  ready: true,
};

describe("clearedForIdentityChange", () => {
  it("登出（next=null）：user 立即清空、落已就绪·未登录", () => {
    const next = clearedForIdentityChange(signedIn, null);
    expect(next.user).toBeNull();
    expect(next.isLoggedIn).toBe(false);
    expect(next.loggedOut).toBe(true);
    expect(next.ready).toBe(true);
  });

  it("换号（next=新 id）：user 立即清空、落加载中、不显示登录引导", () => {
    const next = clearedForIdentityChange(signedIn, "u_b");
    expect(next.user).toBeNull();
    expect(next.isLoggedIn).toBe(false);
    expect(next.loggedOut).toBe(false);
    expect(next.ready).toBe(false);
  });

  it("离线/mock 模式登出：不进入 loggedOut（该模式没有登录引导）", () => {
    const next = clearedForIdentityChange({ ...signedIn, isRemote: false }, null);
    expect(next.loggedOut).toBe(false);
    expect(next.ready).toBe(true);
  });

  it("isRemote 是后端可达性，不随身份变化", () => {
    expect(clearedForIdentityChange({ ...signedIn, isRemote: true }, "u_b").isRemote).toBe(true);
    expect(clearedForIdentityChange({ ...signedIn, isRemote: false }, "u_b").isRemote).toBe(false);
  });
});
