import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { coverDigest, coverKey, parsePublicCovers, publicCovers } from "../src/lib/publicKitCovers";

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

it("按摘要读取清单，只有文件不存在时才允许尝试同批固定文件名", async () => {
  const readFile = vi.mocked((await import("node:fs/promises")).readFile);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const missing = Object.assign(new Error("missing"), { code:"ENOENT" });
  try {
    readFile.mockRejectedValueOnce(missing).mockRejectedValueOnce(missing);
    expect(await publicCovers()).toEqual({});
    expect(readFile.mock.calls.map(args => args[0])).toEqual([
      ".model-sync/public-covers/catalog-" + coverDigest + ".json",
      ".model-sync/public-covers/catalog-gallery.json",
    ]);
    readFile.mockClear().mockRejectedValueOnce(Object.assign(new Error("denied"), { code:"EACCES" }));
    expect(await publicCovers()).toEqual({});
    expect(readFile).toHaveBeenCalledTimes(1);
    readFile.mockClear().mockResolvedValueOnce("{}");
    expect(await publicCovers()).toEqual({});
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("模型封面清单校验失败");
  } finally {
    log.mockRestore();
  }
});

vi.mock("node:fs/promises", () => ({ readFile:vi.fn() }));
