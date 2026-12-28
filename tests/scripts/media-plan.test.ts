import { expect, it } from "vitest";
import { compareMedia } from "../../scripts/lib/media-plan.mjs";

const media = (key: string) => ({ key, bytes: 77, sha256: "ab".repeat(32) });

it("兼容中文、清单乱序和摘要大小写，仅返回统计", () => {
  const a = media("私有/照片 A.jpg");
  const b = media("build/Part.glb");
  expect(compareMedia([a, b], [b, { ...a, sha256: a.sha256.toUpperCase() }])).toEqual({
    ok: true, sourceCount: 2, restoredCount: 2, matched: 2, missing: 0, changed: 0, extra: 0,
  });
});

it("对象键区分大小写，同名同尺寸内容变化、尺寸不符、缺失和额外对象分别统计", () => {
  const source = ["a", "b", "c", "d"].map(media);
  const restored = [media("A"), { ...media("b"), bytes: 78 },
    { ...media("c"), sha256: "0".repeat(64) }, media("d"), media("e")];
  expect(compareMedia(source, restored)).toEqual({
    ok: false, sourceCount: 4, restoredCount: 5, matched: 1, missing: 1, changed: 2, extra: 2,
  });
});

it("空清单不能证明恢复成功", () => {
  expect(compareMedia([], []).ok).toBe(false);
  expect(compareMedia([], [media("a")])).toMatchObject({ ok: false, extra: 1 });
  expect(compareMedia([media("a")], [])).toMatchObject({ ok: false, missing: 1 });
});

it("两端均拒绝路径别名、穿越、绝对路径及签名链接", () => {
  for (const key of ["", "a//b", ".", "..", "a/../b", "a/./b", "x/", "/root", "C:/x", "a\\b",
    "https://example.invalid/a", "a?signature=test", "%2e%2e/b", "a\u0000b", "con.jpg", "b. ", "x\n"]) {
    expect(() => compareMedia([media(key)], [])).toThrow("对象键");
    expect(() => compareMedia([], [media(key)])).toThrow("对象键");
  }
});

it("拒绝重复、无效类型、空文件、超限整数及错误摘要，异常不泄露值", () => {
  const row = media("secret.jpg");
  for (const bad of [null, {}, [null], [row, row], [42],
    ...[0, -1, 2.5, "77", NaN, Infinity, 2 ** 53].map(bytes => [{ ...row, bytes }]),
    ...["secret", "0".repeat(63), "x".repeat(64), 1].map(sha256 => [{ ...row, sha256 }])]) {
    expect(() => compareMedia(bad, [])).toThrow(/^源清单(?:应为数组|条目无效|含重复对象键|含无效的媒体大小|含无效的 SHA-256 摘要)$/);
    expect(() => compareMedia([], bad)).toThrow(/^恢复清单(?:应为数组|条目无效|含重复对象键|含无效的媒体大小|含无效的 SHA-256 摘要)$/);
  }
});
