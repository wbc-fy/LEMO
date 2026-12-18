/**
 * 设计师店铺外链输入归一化（src/lib/shopLinks.ts）。
 * 服务端 shopsguard 才是权威；本组用例锁住前端体验层的口径：
 * 自动补 https、拒绝 http/伪协议/userinfo、与 R-14 相同的 authority 规则。
 */
import { describe, expect, it } from "vitest";
import { normalizeShopInput } from "@/lib/shopLinks";

const base = { platform: "xianyu" as const, url: "", label: "" };

describe("normalizeShopInput", () => {
  it("只写域名时自动补 https://，并 trim 备注", () => {
    expect(normalizeShopInput({ ...base, url: " shop.example.com/items?id=1 ", label: " 我的店 " })).toEqual({
      ok: true,
      value: { platform: "xianyu", url: "https://shop.example.com/items?id=1", label: "我的店" },
    });
  });

  it("已是 https 的链接原样保留", () => {
    expect(normalizeShopInput({ ...base, url: "https://example.com/a/b" })).toEqual({
      ok: true,
      value: { platform: "xianyu", url: "https://example.com/a/b", label: "" },
    });
  });

  it("http 明文明确拒绝（提示改用 https）", () => {
    const r = normalizeShopInput({ ...base, url: "http://example.com/a" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("https");
  });

  it.each([
    ["javascript:", "javascript:alert(document.cookie)"],
    ["data:", "data:text/html,<script>alert(1)</script>"],
    ["ftp:", "ftp://example.com/a"],
    ["缺 host", "https:///evil"],
    ["userinfo", "https://user:pass@example.com/a"],
    ["反斜杠混淆", "https://example.com\\@evil.com"],
    ["空链接", "   "],
  ])("拒绝 %s", (_label, url) => {
    expect(normalizeShopInput({ ...base, url }).ok).toBe(false);
  });

  it("端口非数字拒绝", () => {
    expect(normalizeShopInput({ ...base, url: "https://example.com:abc/a" }).ok).toBe(false);
  });

  it("备注超过 40 字拒绝", () => {
    const r = normalizeShopInput({ ...base, url: "https://example.com", label: "店".repeat(41) });
    expect(r.ok).toBe(false);
  });

  it("链接超过 500 字符拒绝", () => {
    const r = normalizeShopInput({ ...base, url: "https://example.com/" + "a".repeat(500) });
    expect(r.ok).toBe(false);
  });
});
