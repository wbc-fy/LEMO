/**
 * 从 round 目录的全部 matrix-*.json 生成主表（Markdown + CSV）与两行手算。
 * 用法：node bench/summarize.mjs --dir results/round-2026-11-29 --out docs/main-table.md
 */
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const dir = resolve(labDir, args.dir ?? "results/round-2026-11-29");
const out = resolve(labDir, args.out ?? "docs/main-table.md");

const files = [];
async function walk(d) {
  for (const name of await readdir(d)) {
    const p = join(d, name);
    const st = await import("node:fs/promises").then((fs) => fs.stat(p));
    if (st.isDirectory()) await walk(p);
    else if (name.startsWith("matrix-") && name.endsWith(".json")) files.push(p);
  }
}
await walk(dir);
files.sort();

const rows = [];
for (const f of files) {
  const doc = JSON.parse(await readFile(f, "utf8"));
  const arm = basename(dirname(f));
  for (const r of doc.runs) {
    const peakMem = Object.values(r.peak ?? {}).reduce((a, p) => a + (p.memUsedMiB ?? 0), 0);
    const cpuSec = Object.values(r.cpuSeconds ?? {}).reduce((a, x) => a + x, 0);
    rows.push({
      arm,
      backend: doc.backend,
      rate: r.rate,
      rep: r.rep,
      planned: r.planned,
      completed: r.completed,
      completion: r.planned ? (r.completed / r.planned) : null,
      rps: r.actualRps,
      listP50: r.listP50,
      listP95: r.listP95,
      listP99: r.listP99,
      ttfb95: r.listTtfbP95,
      likeP95: r.likeP95,
      failed: r.failedRate,
      dropped: r.droppedIterations,
      dataReceived: r.dataReceived,
      peakMemMiB: Math.round(peakMem * 10) / 10,
      cpuSecPerSuccess: r.completed ? Math.round((cpuSec / r.completed) * 1e6) / 1e6 : null,
      file: f.replace(labDir, ""),
    });
  }
}

const header = [
  "arm", "rate", "rep", "completed/planned", "rps", "listP50", "listP95", "listP99", "ttfb95", "likeP95", "failed%", "dropped", "memMiB(sum peaks)", "cpuSec/success",
];
const lines = [`| ${header.join(" | ")} |`, `| ${header.map(() => "---").join(" | ")} |`];
for (const r of rows.sort((a, b) => a.arm.localeCompare(b.arm) || a.rate - b.rate || a.rep - b.rep)) {
  lines.push(
    `| ${r.arm} | ${r.rate} | ${r.rep} | ${r.completed ?? "?"}/${r.planned} | ${r.rps} | ${round(r.listP50)} | ${round(r.listP95)} | ${round(r.listP99)} | ${round(r.ttfb95)} | ${round(r.likeP95)} | ${r.failed == null ? "?" : (r.failed * 100).toFixed(2)} | ${r.dropped ?? 0} | ${r.peakMemMiB} | ${r.cpuSecPerSuccess ?? "?"} |`
  );
}

await mkdir(dirname(out), { recursive: true });
await writeFile(out, `# 主表（自动生成）\n\n数据源：\`${dir.replace(labDir, "")}\`\n\n${lines.join("\n")}\n`);
await writeFile(out.replace(/\.md$/, ".csv"), toCsv(rows));
console.log(`[summarize] rows=${rows.length} → ${out}`);

// 两行手算检查：取完成率与 P95 各一行
const sampleA = rows.find((r) => r.completed && r.planned && r.rate === 40) ?? rows[0];
const sampleB = rows.find((r) => r.listP95 != null && r.rate === 10) ?? rows.at(-1);
const hand = [
  `A ${sampleA.arm} rate=${sampleA.rate} rep=${sampleA.rep}: completed/planned=${sampleA.completed}/${sampleA.planned}=${((sampleA.completed / sampleA.planned) * 100).toFixed(2)}%; rps=completed/180=${(sampleA.completed / 180).toFixed(2)}`,
  `B ${sampleB.arm} rate=${sampleB.rate}: listP95=${sampleB.listP95}ms（来自 ${sampleB.file} 的 \`list_duration.values["p(95)"]\`）`,
].join("\n");
await writeFile(resolve(labDir, "docs/hand-check.md"), `# 手算\n\n${hand}\n`);
console.log(hand);

function round(n) {
  return n == null ? "?" : Math.round(n * 100) / 100;
}
function toCsv(rs) {
  const cols = ["arm", "backend", "rate", "rep", "planned", "completed", "rps", "listP50", "listP95", "listP99", "ttfb95", "likeP95", "failedRate", "dropped", "dataReceived", "peakMemMiB", "cpuSecPerSuccess", "file"];
  return [cols.join(","), ...rs.map((r) => cols.map((c) => r[c] ?? "").join(","))].join("\n");
}
function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  return res;
}
