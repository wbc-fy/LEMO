import { expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { prepareStatic } from "../../scripts/ops/prepare-global-static.mjs";

it("静态输出只含带指纹的脚本与样式，解压后逐字节一致，不覆盖旧包", async () => {
  const root = await mkdtemp(join(tmpdir(), "lemo-static-"));
  try {
    const src = join(root, "static"), dest = join(root, "release");
    const data = Buffer.from("/* static */".repeat(500));
    const paths = ["chunks/app/[id]/page-1122334455667788.js", "css/0123456789abcdef.css"];
    const deny = ["chunks/runtime.js", "chunks/app-1122334455667788.js.map", "server/page-1122334455667788.js", ".env"];
    for (const path of [...paths, ...deny]) {
      const filename = join(src, path);
      await mkdir(join(filename, ".."), { recursive: true });
      await writeFile(filename, data);
    }
    const totals = await prepareStatic(src, dest);
    expect(totals.files).toBe(2);
    expect(totals.br).toBeLessThan(totals.bytes);
    for (const path of paths) {
      const filename = join(dest, "_next/static", path);
      expect((await readFile(filename)).equals(data)).toBe(true);
      expect((brotliDecompressSync(await readFile(filename + ".br"))).equals(data)).toBe(true);
      expect((gunzipSync(await readFile(filename + ".gz"))).equals(data)).toBe(true);
    }
    for (const path of deny) await expect(readFile(join(dest, "_next/static", path))).rejects.toThrow();
    await expect(prepareStatic(src, dest)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
