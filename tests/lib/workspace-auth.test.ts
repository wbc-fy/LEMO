import { expect, expectTypeOf, it } from "vitest";
import * as flow from "@lemo/auth/authFlow";
import { clearedForIdentityChange, type AuthSnapshot } from "@lemo/auth/authTransition";
import * as legacyFlow from "@/features/auth/authFlow";
import * as legacyTransition from "@/features/auth/authTransition";
import type { User } from "@/lib/types";

it("旧入口复用共享函数，旧快照仍绑定完整用户类型", () => {
  expect(legacyFlow.safeReturnPath).toBe(flow.safeReturnPath);
  expect(legacyFlow.authErrorMessage).toBe(flow.authErrorMessage);
  expect(legacyFlow.resolveVerifyOutcome).toBe(flow.resolveVerifyOutcome);
  expect(legacyFlow.verifyStateFor).toBe(flow.verifyStateFor);
  expect(legacyFlow.verifyCopy).toBe(flow.verifyCopy);
  expect(legacyTransition.clearedForIdentityChange).toBe(clearedForIdentityChange);
  expectTypeOf<legacyTransition.AuthSnapshot>().toEqualTypeOf<AuthSnapshot<User>>();
  expectTypeOf(legacyTransition.clearedForIdentityChange).toEqualTypeOf<
    (prev: legacyTransition.AuthSnapshot, nextUserId: string | null) => legacyTransition.AuthSnapshot
  >();
});

it("保留站内深链，规范化后以双斜杠开头时使用指定回退页", () => {
  const back = (returnTo: string) =>
    flow.safeReturnPath(new URLSearchParams({ returnTo }).toString(), "/home");
  expect(back("/kits/42?view=parts#details")).toBe("/kits/42?view=parts#details");
  expect(back("/kits/%2e%2e//example.invalid")).toBe("/home");
});

it("验证错误分类决定重试或重发，缺少参数时优先显示链接不完整", () => {
  const outcome = flow.resolveVerifyOutcome({ status: 503 });
  expect(flow.verifyCopy(flow.verifyStateFor(true, outcome))).toMatchObject({
    canRetry: true, canResend: false,
  });
  expect(flow.verifyStateFor(false, outcome)).toBe("invalid");
  const expired = flow.resolveVerifyOutcome({ status: 400 });
  expect(flow.verifyCopy(flow.verifyStateFor(true, expired))).toMatchObject({
    canRetry: false, canResend: true,
  });
});

it("共享包可清理自定义用户快照，换号与登出均不修改原对象", () => {
  const prev = Object.freeze({
    user: { alias: "示例" }, isLoggedIn: true, isRemote: true, loggedOut: false, ready: true,
  });
  const switching = clearedForIdentityChange(prev, "next");
  expectTypeOf(switching.user).toEqualTypeOf<{ alias: string } | null>();
  expect(switching).toEqual({
    user: null, isLoggedIn: false, isRemote: true, loggedOut: false, ready: false,
  });
  expect(clearedForIdentityChange(switching, null)).toEqual({
    user: null, isLoggedIn: false, isRemote: true, loggedOut: true, ready: true,
  });
  expect(prev.user.alias).toBe("示例");
});
