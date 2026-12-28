// 以 #392 的独立生产构建为基线。每个入口预留 10% 编译差异，调整前先核对新增依赖。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const baselineKiB = {
  "/": 262, "/login": 260, "/cabinet": 517, "/kits": 369, "/kits/[id]": 468,
  "/kits/watch": 330, "/search": 395, "/publish": 450, "/admin": 460,
  "/agent": 231, "/posts/[id]": 413, "/mod-parts": 519,
};

/**
 * 同一文件在共享脚本、各级布局与本页中只计一次。缺清单或丢文件必须失败。
 * @param {Record<string, string[]>} pages
 * @param {string[]} rootFiles
 * @param {(file: string) => Uint8Array} readChunk
 * @param {Record<string, number>} [baselines]
 */
export function measurePages(pages, rootFiles, readChunk, baselines = baselineKiB) {
  const cache = new Map();
  function scripts(files, name) {
    if (!Array.isArray(files) || !files.every(f => typeof f === "string")) {
      throw new Error("构建清单无效或缺失 " + name);
    }
    return files.filter(f => f.endsWith(".js"));
  }
  const common = scripts(rootFiles, "rootMainFiles");
  if (!common.length) throw new Error("缺少共享脚本");
  return Object.entries(baselines).map(([route, baseline]) => {
    const chunks = new Set(common);
    let prefix = "";
    function include(entry) {
      const files = scripts(pages[entry], entry);
      if (entry.endsWith("/page") && !files.length) throw new Error("缺少页面脚本 " + entry);
      for (const file of files) chunks.add(file);
    }
    include("/layout");
    for (const part of route.split("/").filter(Boolean)) {
      prefix += "/" + part;
      if (Object.hasOwn(pages, prefix + "/layout")) include(prefix + "/layout");
    }
    include(prefix + "/page");
    let bytes = 0;
    for (const file of chunks) {
      if (!file.startsWith("static/") || /[\\:]/.test(file) || file.split("/").includes("..")) {
        throw new Error("静态脚本路径越界");
      }
      if (!cache.has(file)) {
        const data = readChunk(file);
        if (!data.length) throw new Error("空脚本 " + file);
        cache.set(file, gzipSync(data, { level: 6 }).length);
      }
      bytes += cache.get(file);
    }
    const limitKiB = Math.ceil(baseline * 110 / 100);
    return { route, chunks: chunks.size, gzipKiB: Math.ceil(bytes / 1024), limitKiB, over: bytes > limitKiB * 1024 };
  });
}

export function pageBudget(dist) {
  const manifest = name => JSON.parse(readFileSync(join(dist, name), "utf8"));
  return measurePages(manifest("app-build-manifest.json").pages, manifest("build-manifest.json").rootMainFiles,
    file => readFileSync(join(dist, file)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = pageBudget(process.argv[2] || ".e2e-next");
  console.table(rows);
  if (rows.some(row => row.over)) process.exitCode = 1;
}
