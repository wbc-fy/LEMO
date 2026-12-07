/**
 * 首屏测量结果对比：读两份 home-first-paint.mjs 输出的 JSON，打印同口径对照表。
 *
 * 用法：
 *   node scripts/perf/compare.mjs perf/before.json perf/after.json
 *   node scripts/perf/compare.mjs before.json after.json --md > perf.md
 */
import { readFileSync } from "node:fs";

const [beforePath, afterPath] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!beforePath || !afterPath) {
  console.error("用法：node scripts/perf/compare.mjs <before.json> <after.json> [--md]");
  process.exit(2);
}
const asMarkdown = process.argv.includes("--md");
const before = JSON.parse(readFileSync(beforePath, "utf8"));
const after = JSON.parse(readFileSync(afterPath, "utf8"));

const METRICS = [
  ["TTFB", "TTFB"],
  ["FCP", "FCP"],
  ["LCP", "LCP"],
  ["TBT", "TBT"],
  ["主线程任务", "主线程任务"],
  ["脚本执行", "脚本执行"],
  ["JS 字节", "JS 字节"],
  ["首屏 JS（load 前）", "首屏 JS（load 前）"],
  ["图片字节", "图片字节"],
  ["首屏图片（load 前）", "首屏图片（load 前）"],
  ["总字节", "总字节"],
  ["请求数", "请求数"],
  ["首屏请求（load 前）", "首屏请求（load 前）"],
  ["RSC 请求", "RSC 请求"],
  ["首屏 RSC（load 前）", "首屏 RSC（load 前）"],
  ["帖卡预取", "帖卡预取"],
  ["DOM 节点", "DOM 节点"],
];

const pct = (a, b) => {
  if (!a) return b === 0 ? "0%" : "新增";
  const d = ((b - a) / a) * 100;
  return `${d > 0 ? "+" : ""}${d.toFixed(1)}%`;
};
const human = (key, value) => {
  if (key.endsWith("字节")) return `${Math.round(value / 1024)} KB`;
  return String(value);
};

const scenarios = Object.keys(before.summary).filter((key) => after.summary[key]);
const rows = [];
rows.push(["场景", ...METRICS.map(([label]) => label)]);
for (const scenario of scenarios) {
  const b = before.summary[scenario];
  const a = after.summary[scenario];
  for (const [label, key] of METRICS) {
    rows.push([`${scenario} · ${label}`, `${human(key, b[key])}`, `${human(key, a[key])}`, pct(b[key], a[key])]);
  }
}

if (asMarkdown) {
  console.log("| 场景 / 指标 | 优化前 | 优化后 | 变化 |");
  console.log("| --- | ---: | ---: | ---: |");
  for (const [name, b, a, d] of rows.slice(1)) console.log(`| ${name} | ${b} | ${a} | ${d} |`);
} else {
  for (const [scenario, ...cells] of rows) {
    console.log(`${scenario}\t${cells.join("\t")}`);
  }
}
