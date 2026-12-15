import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { parsePublicCovers } from "../src/lib/publicKitCovers";

const row = { name:"测试", brand:"示例", productNo:"", site:"来源", image:"https://example.org/a.jpg", page:"https://example.org/a" };
function read(fields = {}, digest?: string) {
  const raw = JSON.stringify({ abcdefghijklmno:{ ...row, ...fields } });
  return parsePublicCovers(raw, digest ?? createHash("sha256").update(raw).digest("hex"));
}

it("只公开图源和匹配信息", () => {
  const { site, image, page, ...identity } = row;
  expect(read({ privateNote:"内部" }).abcdefghijklmno).toEqual({ site, image, page, identity });
});
it("拒绝未核对批次、不完整署名和非公开链接", () => {
  expect(() => read({}, "old")).toThrow();
  for (const fields of [{site:" "},{page:"javascript:void(0)"},{image:"https://www.hpoi.cn/1"},
    {image:"https://example.org/a?token=x"},{page:"https://user@example.org/a"}]) {
    expect(() => read(fields)).toThrow();
  }
});
