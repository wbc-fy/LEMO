import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { coverKey, parsePublicCovers } from "../src/lib/publicKitCovers";

const row = { name:"测试", brand:"示例", productNo:"", site:"来源", file:"abcdefghijklmno-1234567890abcdefabcd.jpg", page:"https://example.org/a" };
function read(fields = {}, digest?: string) {
  const raw = JSON.stringify({ abcdefghijklmno:{ ...row, ...fields } });
  return parsePublicCovers(raw, digest ?? createHash("sha256").update(raw).digest("hex"));
}

it("只公开图源和匹配信息", () => {
  const { site, file, page, ...identity } = row;
  const image = "/api/kit-covers/" + file;
  expect(read({ privateNote:"内部" }).abcdefghijklmno).toEqual({ site, image, page, identity });
});
it("拒绝未核对批次、不完整署名和非公开链接", () => {
  expect(() => read({}, "old")).toThrow();
  for (const fields of [{site:" "},{page:"javascript:void(0)"},{page:"https://www.hpoi.cn/1"},
    {file:"https://example.org/a?token=x"},{file:"other"+row.file},{page:"https://user@example.org/a"}]) {
    expect(() => read(fields)).toThrow();
  }
});

it("只签发已发布型号的原图和配对缩略图", () => {
  const covers = read();
  const thumb = row.file.replace(".jpg","-thumb.webp");
  for (const file of [row.file,thumb]) expect(coverKey(covers,file)).toBe("mod-parts/kit-covers/" + file);
  for (const file of ["../" + row.file,row.file + ".glb",thumb + "?x",row.file.replace("123","abc")]) {
    expect(coverKey(covers,file)).toBeNull();
  }
});

it("只接受同款图库并过滤无关参数", () => {
  const second = row.file.replace("1234","aaaa");
  const covers = read({ gallery:[second], info:{scale:"1/100", internal:"x", size:9} });
  expect(coverKey(covers,second)).toBe("mod-parts/kit-covers/" + second);
  expect(coverKey(covers,second.replace(".jpg","-thumb.webp"))).toBeTruthy();
  expect(covers.abcdefghijklmno.info).toEqual({scale:"1/100"});
  for (const gallery of [[row.file],[second,second],[second.replace("abc","zzz")],["../x"],["https://example.org/x"]]) {
    expect(() => read({gallery})).toThrow();
  }
});
