/**
 * https 外链归一化（src/lib/externalUrl.ts）：店铺外链与作品商品链接共用的体验层，
 * 规则必须与服务端 shopsguard / modparts 钩子同口径（权威仍在服务端）。
 */
import { describe, expect, it } from "vitest";
import { normalizeHttpsUrl } from "@/lib/externalUrl";

describe("normalizeHttpsUrl", () => {
  it("只写域名自动补 https 并 trim", () => {
    expect(normalizeHttpsUrl(" shop.example.com/item ")).toEqual({
      ok: true,
      url: "https://shop.example.com/item",
    });
  });

  it("http 明文拒绝", () => {
    const r = normalizeHttpsUrl("http://shop.example.com/item");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("https");
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "ftp://shop.example.com/x", "https:///x", "https://u:p@shop.example.com/x"])(
    "拒绝 %s",
    (url) => expect(normalizeHttpsUrl(url).ok).toBe(false)
  );

  it("空输入用调用方文案", () => {
    const r = normalizeHttpsUrl("", { emptyText: "请填写商品链接" });
    expect(r).toEqual({ ok: false, error: "请填写商品链接" });
  });
});
