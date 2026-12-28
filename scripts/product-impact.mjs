#!/usr/bin/env node
// 只读协作工具。产品范围是额外提示，CI 仍按原选择器判定。
import { execFileSync } from "node:child_process";
import { createReadStream, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { plan } from "./ci-impact.mjs";
import { productScope } from "./lib/product-scope.mjs";
import { checkProductBuild, ProductBuildError } from "./lib/product-build.mjs";
import { compareMedia } from "./lib/media-plan.mjs";

const usage = [
  "node scripts/product-impact.mjs [--only 产品] [-- 路径…]",
  "产品可选 web-cn、web-global、android-cn、pwa-cn、community、worker。",
  "不指定路径时检查整个分支及工作区。显式路径仅作预演。",
  "node scripts/product-impact.mjs --build   从标准输入读取 {cn, international}",
  "node scripts/product-impact.mjs --media   从标准输入读取 {source, restored}",
  "node scripts/product-impact.mjs --media -- 源目录 恢复目录   仅核对已解压的离线媒体副本",
].join("\n");

function changes() {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  const git = (...args) => execFileSync("git", args, {
    cwd, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  const base = process.env.IMPACT_BASE || "origin/main";
  const fork = git("merge-base", "HEAD", "--end-of-options", base).trim();
  if (!/^[a-f0-9]{40,64}$/.test(fork)) throw Error();
  const diff = (...refs) => git("diff", "--no-renames", "--name-only", "-z", ...refs, "--");
  const raw = [diff(fork, "HEAD"), diff("HEAD", "--cached"), diff(),
    git("ls-files", "--others", "--exclude-standard", "-z")];
  return [...new Set(raw.flatMap(s => s.split("\0")).filter(Boolean))];
}

function inventory(mode) {
  // 输入可能含私密配置。禁止把解析异常、对象键或取值写到日志。
  const input = JSON.parse(readFileSync(0, "utf8").replace(/^\uFEFF/, ""));
  if (mode === "build") return checkProductBuild(input.cn, input.international);
  return compareMedia(input.source, input.restored);
}

// 两个目录均须为静止的本地副本，按流读取大模型文件，不跟随符号链接。
async function folder(root, seen) {
  const items = [];
  async function visit(path) {
    const before = lstatSync(path, { bigint: true });
    if (before.isDirectory()) {
      for (const name of readdirSync(path)) await visit(join(path, name));
    } else {
      if (!before.isFile() || seen.has(before.dev + ":" + before.ino)) throw Error();
      seen.add(before.dev + ":" + before.ino);
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(path)) hash.update(chunk);
      items.push({ key: relative(root, path).split(sep).join("/"), bytes: Number(before.size), sha256: hash.digest("hex") });
    }
    const after = lstatSync(path, { bigint: true });
    if (["dev", "ino", "size", "mtimeNs", "ctimeNs"].some(k => before[k] !== after[k])) throw Error();
  }
  await visit(root);
  return items;
}

async function compareFolders(args) {
  if (args.length !== 2 || args.some(p => !p || !lstatSync(p).isDirectory())) throw Error();
  const [a, b] = args.map(p => realpathSync(p));
  const outside = p => isAbsolute(p) || p.startsWith(".." + sep);
  if (!outside(relative(a, b)) || !outside(relative(b, a))) throw Error();
  const seen = new Set();
  return compareMedia(await folder(a, seen), await folder(b, seen));
}

async function main() {
  const { values, positionals } = parseArgs({
    options: { only: { type: "string" }, build: { type: "boolean" },
      media: { type: "boolean" }, help: { type: "boolean" } },
    allowPositionals: true,
  });
  if (values.help) { console.log(usage); return; }
  if (values.build || values.media) {
    if (values.only !== undefined || (values.build && (values.media || positionals.length))) throw Error();
    const result = positionals.length ? await compareFolders(positionals) : inventory(values.build ? "build" : "media");
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
    return;
  }
  const only = values.only;
  if (only !== undefined && !["web-cn","web-global","android-cn","pwa-cn","community","worker"].includes(only)) throw Error();
  const files = positionals.length ? positionals : changes();
  const scope = productScope(files);
  const ci = plan(files);
  const outside = only === undefined ? [] : scope.targets.filter(t => t !== only);
  const ok = files.length > 0 && !scope.unknown.length && !outside.length;
  console.log(JSON.stringify({
    mode: positionals.length ? "preview" : "worktree", fileCount: files.length,
    ...scope, only, outside, ok, ci: { full: ci.full, reason: ci.reason },
  }, null, 2));
  if (!ok) process.exitCode = 1;
}

try { await main(); }
catch (error) {
  console.error(error instanceof ProductBuildError ? error.message :
    "检查未完成。请核对参数、Git 基线、离线副本路径或标准输入结构和配置。可用 --help 查看用法。");
  process.exitCode = 2;
}
