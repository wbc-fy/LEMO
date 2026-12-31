// 运行于已验证的国际网页镜像，输入 .next/static，输出到全新的独立目录。
// 不扫描服务端包、媒体或用户文件。新版本未准备好时由原 Next 路径继续提供。
import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

export async function prepareStatic(source, output) {
  if (!(await lstat(source)).isDirectory()) throw Error("静态目录无效");
  await mkdir(output);
  const totals = { files: 0, bytes: 0, br: 0, gzip: 0 };
  async function visit(relative) {
    for (const entry of await readdir(join(source, relative), { withFileTypes: true })) {
      if (!/^[a-zA-Z0-9_.@()[\]-]+$/.test(entry.name)) continue;
      const path = join(relative, entry.name);
      if (entry.isDirectory()) {
        if (relative || ["chunks", "css"].includes(entry.name)) await visit(path);
        continue;
      }
      if (!relative || !entry.isFile() || !/[a-f0-9]{16}\.(js|css)$/.test(entry.name)) continue;
      const bytes = await readFile(join(source, path));
      const dest = join(output, "_next", "static", path);
      await mkdir(dirname(dest), { recursive: true });
      const br = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
      const gzip = gzipSync(bytes, { level: 9 });
      for (const [suffix, data] of [["", bytes], [".br", br], [".gz", gzip]]) {
        await writeFile(dest + suffix, data, { flag: "wx", mode: 0o644 });
      }
      totals.files++;
      totals.bytes += bytes.length;
      totals.br += br.length;
      totals.gzip += gzip.length;
    }
  }
  await visit("");
  if (!totals.files) throw Error("未找到带内容指纹的静态文件");
  return totals;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw Error("请指定构建静态目录与新输出目录");
  console.log(await prepareStatic(resolve(process.argv[2]), resolve(process.argv[3])));
}
