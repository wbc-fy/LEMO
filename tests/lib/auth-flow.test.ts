/**
 * 账号域纯函数契约（指南 31/32）：
 * 回跳安全、认证错误映射、验证链接落态与文案（含「不冒充已过期」）。
 */
import { describe, expect, it } from "vitest";
import {
  authErrorMessage,
  resolveVerifyOutcome,
  safeReturnPath,
  verifyCopy,
  verifyStateFor,
} from "../../src/features/auth/authFlow";

describe("safeReturnPath（防开放重定向）", () => {
  it("只放行站内相对路径", () => {
    expect(safeReturnPath("?returnTo=%2Fme%2Fdrafts")).toBe("/me/drafts");
    expect(safeReturnPath("?returnTo=/publish%3Ffrom%3Dmy-posts")).toBe("/publish?from=my-posts");
  });

  it("绝对地址 / 协议相对 / 带协议 / 空值一律回落 /me", () => {
    for (const bad of [
      "",
      "?returnTo=https%3A%2F%2Fevil.com",
      "?returnTo=%2F%2Fevil.com",
      "?returnTo=javascript%3Aalert(1)",
      "?returnTo=me",
    ]) {
      expect(safeReturnPath(bad)).toBe("/me");
    }
    expect(safeReturnPath("", "/")).toBe("/");
  });

  /* V3.1.1：反斜杠/制表符能绕过字符串前缀检查——WHATWG 把 "\" 当 "/"，
     `/\evil.com` 解析出 origin=evil.com；Next App Router 跨源即 location.assign。 */
  it("反斜杠 / 制表符等规范化绕过一律回落", () => {
    for (const bad of [
      "?returnTo=%2F%5Cevil.com", // "/\evil.com"
      "?returnTo=%2F%5C%5Cevil.com", // "/\\evil.com"
      "?returnTo=%2F%09%2Fevil.com", // "/\t/evil.com"
      "?returnTo=%2F%0A%2Fevil.com", // "/\n/evil.com"
    ]) {
      expect(safeReturnPath(bad)).toBe("/me");
    }
    expect(safeReturnPath("?returnTo=%2F%5Cevil.com", "/")).toBe("/");
  });

  it("点段折叠后 pathname 变成 //host 也回落（二次解析=协议相对地址）", () => {
    for (const bad of [
      "?returnTo=%2Fa%2F..%2F%2Fexample.com", // /a/..//example.com
      "?returnTo=%2F.%2F%2Fexample.com", // /.//example.com
      "?returnTo=%2F%2E%2F%2Fexample.com", // /.//example.com（点用 %2E 编码）
      "?returnTo=%2Fa%2F..%2F%2Fexample.com%2Fx", // /a/..//example.com/x
    ]) {
      expect(safeReturnPath(bad)).toBe("/me");
    }
  });

  it("站内深链与查询串原样保留（不过度收紧）", () => {
    expect(safeReturnPath("?returnTo=%2Fpublish%3Ft%3D12%3A00")).toBe("/publish?t=12:00");
    expect(safeReturnPath("?returnTo=%2Fme%2Fblocks")).toBe("/me/blocks");
    expect(safeReturnPath("?returnTo=%2F")).toBe("/");
  });
});

describe("authErrorMessage", () => {
  it("字段级冲突优先于状态码", () => {
    expect(authErrorMessage({ status: 400, response: { data: { handle: { message: "x" } } } }, "兜底"))
      .toBe("该用户名已被占用，换一个试试");
    expect(authErrorMessage({ status: 400, response: { data: { email: { message: "x" } } } }, "兜底"))
      .toBe("该邮箱已被注册，可直接登录");
  });

  it("403 给封禁文案；400 用调用方兜底；未知错误保留原文", () => {
    expect(authErrorMessage({ status: 403 }, "兜底")).toContain("账号已被封禁");
    expect(authErrorMessage({ status: 400 }, "邮箱/用户名或密码错误")).toBe("邮箱/用户名或密码错误");
    expect(authErrorMessage(new Error("网络中断"), "兜底")).toBe("网络中断");
    expect(authErrorMessage(null, "兜底")).toBe("操作失败，请稍后重试");
  });

  it("人机验证错误直接透传服务器文案", () => {
    expect(authErrorMessage({ message: "请先完成人机验证" }, "兜底")).toBe("请先完成人机验证");
  });
});

describe("邮箱验证落态", () => {
  it("无 token = 链接不完整（invalid），不是已过期", () => {
    expect(verifyStateFor(false)).toBe("invalid");
    expect(verifyStateFor(true)).toBe("checking");
    expect(verifyStateFor(true, "ok")).toBe("ok");
  });

  it("一次性链接重复打开 / 参数被截断 → expired", () => {
    expect(resolveVerifyOutcome({ status: 404 })).toBe("expired");
    expect(resolveVerifyOutcome({ status: 400 })).toBe("expired");
    expect(resolveVerifyOutcome({ message: "Verification token expired" })).toBe("expired");
  });

  it("5xx / 网络失败 → network（可重试，不冒充已过期）", () => {
    expect(resolveVerifyOutcome({ status: 500 })).toBe("network");
    expect(resolveVerifyOutcome({ status: 0 })).toBe("network");
    expect(resolveVerifyOutcome(new Error("Failed to fetch"))).toBe("network");
  });

  it("四态文案互不混淆：确认中不说成功；成功给主 CTA；过期才给重发", () => {
    expect(verifyCopy("checking").title).not.toContain("成功");
    expect(verifyCopy("checking").primaryHref).toBeUndefined();
    expect(verifyCopy("ok").primaryHref).toBe("/me");
    expect(verifyCopy("ok").canResend).toBe(false);
    expect(verifyCopy("expired").canResend).toBe(true);
    expect(verifyCopy("invalid").canResend).toBe(true);
    expect(verifyCopy("network").canRetry).toBe(true);
    expect(verifyCopy("network").canResend).toBe(false);
  });
});
