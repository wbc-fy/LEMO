/**
 * 首屏 Bundle 结构分析（生产构建产物，不需要启动服务器）。
 *
 * 为什么需要：`next build` 只给整条路由的 "First Load JS"，看不出**谁**在被
 * 首屏加载。本脚本按 `.next/app-build-manifest.json` 列出该路由实际首屏引用的
 * 每个 chunk，称原始/ gzip 字节，并按依赖特征串扫描重包（three / R3F / drei /
 * 灯箱 / 表单 / zod …）——与 LESSONS §1.13 的 chunkdiff 同一口径，但可重复执行。
 *
 * 用法：
 *   node scripts/perf/home-bundle.mjs                 # 默认分析首页 /page
 *   node scripts/perf/home-bundle.mjs --route /build/page
 *   node scripts/perf/home-bundle.mjs --compare /build/page
 *   node scripts/perf/home-bundle.mjs --json out.json
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const DIST = arg("dist", ".next");
const ROUTE = arg("route", "/page");
const COMPARE = arg("compare", "");
const JSON_OUT = arg("json", "");

const manifestPath = join(DIST, "app-build-manifest.json");
if (!existsSync(manifestPath)) {
  console.error(`找不到 ${manifestPath}：先跑 npm run build`);
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

/** 首屏 chunk 列表（顺序 = HTML 脚本顺序；app 目录的 key 形如 "/page"） */
function filesFor(route) {
  const files = manifest.pages?.[route];
  if (!files) {
    const routes = Object.keys(manifest.pages ?? {}).filter((k) => k.endsWith("/page"));
    throw new Error(`清单里没有 ${route}；可用：${routes.slice(0, 12).join(", ")} …`);
  }
  return files.filter((f) => f.endsWith(".js"));
}

const HEAVY_SIGNATURES = [
  ["three", /three\.module|THREE\.WebGLRenderer|WebGLRenderer/],
  ["@react-three/fiber", /react-three-fiber|ReactThreeFiber|useFrame/],
  ["@react-three/drei", /drei|OrbitControls/],
  ["three-stdlib", /three-stdlib|GLTFLoader/],
  ["灯箱 yet-another-react-lightbox", /yet-another-react-lightbox|Lightbox/],
  ["react-hook-form", /react-hook-form|useForm/],
  ["zod", /ZodError|zod/i],
  ["radix", /@radix-ui|Radix/],
  ["pocketbase", /PocketBase|pocketbase/],
  ["zustand", /zustand/],
];

function analyze(route) {
  const files = filesFor(route);
  let raw = 0;
  let gzip = 0;
  const rows = [];
  for (const file of files) {
    const full = join(DIST, file);
    if (!existsSync(full)) {
      rows.push({ file, raw: 0, gzip: 0, missing: true });
      continue;
    }
    const buf = readFileSync(full);
    const gz = gzipSync(buf, { level: 9 }).length;
    raw += buf.length;
    gzip += gz;
    rows.push({ file, raw: buf.length, gzip: gz, text: buf.toString("utf8") });
  }
  const heavy = {};
  for (const [name, pattern] of HEAVY_SIGNATURES) {
    const hits = rows.filter((r) => !r.missing && pattern.test(r.text)).map((r) => r.file.split("/").pop());
    if (hits.length) heavy[name] = hits;
  }
  return {
    route,
    files: rows.map(({ file, raw: r, gzip: g, missing }) => ({ file, raw: r, gzip: g, missing })),
    totalRaw: raw,
    totalGzip: gzip,
    heavy,
  };
}

const fmt = (n) => `${(n / 1024).toFixed(1)} KB`;
const main = analyze(ROUTE);
console.log(`\n== 首屏 chunk：${ROUTE} ==`);
for (const f of main.files) {
  console.log(`  ${fmt(f.raw).padStart(9)} raw  ${fmt(f.gzip).padStart(9)} gz   ${f.missing ? "[缺文件] " : ""}${f.file}`);
}
console.log(`  ${"-".repeat(50)}`);
console.log(`  ${fmt(main.totalRaw).padStart(9)} raw  ${fmt(main.totalGzip).padStart(9)} gz   首屏 JS 合计（${main.files.length} 块）`);

console.log("\n== 重依赖特征串（命中 = 该包被首屏静态引用） ==");
if (!Object.keys(main.heavy).length) console.log("  未命中任何重依赖特征串");
for (const [name, chunks] of Object.entries(main.heavy)) {
  console.log(`  ${name}: ${chunks.join(", ")}`);
}

if (COMPARE) {
  const other = analyze(COMPARE);
  const otherSet = new Set(other.files.map((f) => f.file));
  const extra = main.files.filter((f) => !otherSet.has(f.file));
  const extraRaw = extra.reduce((s, f) => s + f.raw, 0);
  const extraGzip = extra.reduce((s, f) => s + f.gzip, 0);
  console.log(`\n== 与 ${COMPARE} 的首屏差集 ==`);
  console.log(`  多出 ${extra.length} 块 / ${fmt(extraRaw)} raw / ${fmt(extraGzip)} gz`);
  for (const f of extra) console.log(`    + ${fmt(f.raw).padStart(9)} raw  ${f.file}`);
}

if (JSON_OUT) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(JSON_OUT, JSON.stringify({ main, compare: COMPARE ? analyze(COMPARE) : null }, null, 2), "utf8");
  console.log(`\n[budget] 已写入 ${JSON_OUT}`);
}
