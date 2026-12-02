import { describe, expect, it } from "vitest";

import { ensureKaomoji, hasKaomoji, stripEmoji } from "@/lib/agent/style";

describe("小乐回复风格兜底", () => {
  it("清掉彩色 emoji，保留正文和颜文字", () => {
    expect(stripEmoji("你好呀😊 (＾▽＾)")).toBe("你好呀 (＾▽＾)");
    expect(stripEmoji("谢谢❤️")).toBe("谢谢");
    expect(stripEmoji("好的👍")).toBe("好的");
  });

  it("识别常见颜文字，不把普通数字当颜文字", () => {
    expect(hasKaomoji("好的 (＾▽＾)")).toBe(true);
    expect(hasKaomoji("好的 (*^▽^*)")).toBe(true);
    expect(hasKaomoji("好的（・ω・）")).toBe(true);
    expect(hasKaomoji("长度 125 毫米")).toBe(false);
  });

  it("没有颜文字时补一个，已有则不再重复", () => {
    expect(ensureKaomoji("好的")).toBe("好的(＾▽＾)");
    expect(ensureKaomoji("好的 (＾▽＾)")).toBe("好的 (＾▽＾)");
  });
});
