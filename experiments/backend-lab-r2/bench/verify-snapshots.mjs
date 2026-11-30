/**
 * 一键跑完 3 种排序 × 2 个分类的快照对账（各 20 页 / 400 条），汇总为 JSON。
 *
 * 用法：node bench/verify-snapshots.mjs [--pages 20] [--limit 20]
 * 前置：MySQL/API/PocketBase 三服务在线，且两侧装载同一份 fixtures。
 * 退出码：1 = 出现非并列差异或 ID 集合不同。
 */
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const pages = String(args.pages ?? 20);
const limit = String(args.limit ?? 20);
const combos = [
  { sort: "lastReply", category: "" },
  { sort: "newest", category: "" },
  { sort: "hot", category: "" },
  { sort: "lastReply", category: "机娘" },
  { sort: "newest", category: "机甲" },
  { sort: "hot", category: "其他" },
];

const rows = [];
let failed = 0;
await mkdir(`${labDir}results`, { recursive: true });

for (const { sort, category } of combos) {
  const tag = `${sort}-${category || "all"}`;
  const common = ["bench/snapshot.mjs", "--pages", pages, "--limit", limit, "--sort", sort];
  if (category) common.push("--category", category);
  for (const backend of ["pb", "java"]) {
    const out = `results/${backend}-snap-${tag}.json`;
    const run = spawnSync(process.execPath, [...common, "--backend", backend, "--out", out], {
      cwd: labDir,
      encoding: "utf8",
    });
    if (run.status !== 0) {
      console.error(run.stderr || run.stdout);
      throw new Error(`snapshot ${backend}/${tag} 失败`);
    }
  }
  const cmp = spawnSync(
    process.execPath,
    ["bench/snapshot.mjs", "--compare", `results/pb-snap-${tag}.json`, `results/java-snap-${tag}.json`],
    { cwd: labDir, encoding: "utf8" }
  );
  const report = JSON.parse(cmp.stdout);
  await writeFile(`${labDir}results/compare-${tag}.json`, JSON.stringify(report, null, 2));
  rows.push({
    combo: tag,
    pages: report.pagesCompared,
    sameIdSet: report.sameIdSet,
    identicalOrder: report.identicalOrder,
    tieDifferences: report.tieDifferences,
    problems: report.problems.length,
  });
  if (!report.sameIdSet || report.problems.length) failed++;
  console.log(
    `${tag.padEnd(22)} sameSet=${report.sameIdSet} ordered=${report.identicalOrder} tieDiff=${report.tieDifferences} problems=${report.problems.length}`
  );
}

const doc = { generatedAt: new Date().toISOString(), pages, limit, rows, failed };
await writeFile(`${labDir}results/snapshot-verify.json`, JSON.stringify(doc, null, 2));
console.log(`[verify] ${failed === 0 ? "ALL PASS" : `FAILED ${failed}`} → results/snapshot-verify.json`);
if (failed) process.exitCode = 1;

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  }
  return res;
}
