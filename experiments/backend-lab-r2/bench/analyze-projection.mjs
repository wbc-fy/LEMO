/**
 * 汇总投影矩阵：逐轮表 + 每个 (rate, block) 的 A→B、B→C、A→C 字节/延迟差，
 * 并对 3 个配对块取中位数与范围；同时解析 ndjson 的 Content-Encoding/overlay 标签。
 *
 * 用法：node bench/analyze-projection.mjs --dir results/projection/plan --out docs/projection-report.md
 */
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const dir = resolve(labDir, args.dir ?? "results/projection/plan");
const out = resolve(labDir, args.out ?? "docs/projection-matrix.md");

const rows = [];
const dirs = (await readdir(dir)).filter((d) => d.startsWith("edge-"));
for (const d of dirs) {
  const m = /^edge-(\d+)-block(\d+)-(full|posts|posts-users)$/.exec(d);
  if (!m) continue;
  const rate = Number(m[1]);
  const block = Number(m[2]);
  const projection = m[3];
  const file = join(dir, d, "matrix-pb.json");
  let doc;
  try { doc = JSON.parse(await readFile(file, "utf8")); } catch { continue; }
  const run = doc.runs?.[0];
  if (!run) continue;
  const enc = new Map();
  const overlay = new Map();
  try {
    const nd = join(dir, d, "k6", `measured-pb-${rate}-1.ndjson`);
    for (const line of (await readFile(nd, "utf8")).split("\n")) {
      if (!line) continue;
      const p = JSON.parse(line);
      if (p.type !== "Point") continue;
      if (p.metric === "list_encoding") {
        const k = p.data.tags?.encoding ?? "?";
        enc.set(k, (enc.get(k) ?? 0) + 1);
      }
      if (p.metric === "list_overlay") {
        const k = p.data.tags?.present ?? "?";
        overlay.set(k, (overlay.get(k) ?? 0) + 1);
      }
    }
  } catch { /* ndjson 缺失时留空 */ }
  rows.push({
    rate, block, projection,
    dir: d,
    planned: run.planned,
    completed: run.completed,
    opsTotal: run.opsTotal,
    rps: run.actualRps,
    p50: run.listP50,
    p95: run.listP95,
    p99: run.listP99,
    ttfb95: run.listTtfbP95,
    likeP95: run.likeP95,
    failed: run.failedRate,
    dropped: run.droppedIterations,
    postsBytes: run.postsBytesAvg,
    usersBytes: run.usersBytesAvg,
    totalBytes: run.successBytesAvg,
    edgeMbps: run.edge?.mbps,
    encoding: Object.fromEntries(enc),
    overlay: Object.fromEntries(overlay),
  });
}

// 每个 rate/block 的 A/B/C 配对
const pairs = [];
for (const rate of [...new Set(rows.map((r) => r.rate))].sort((a, b) => a - b)) {
  for (const block of [1, 2, 3]) {
    const a = rows.find((r) => r.rate === rate && r.block === block && r.projection === "full");
    const b = rows.find((r) => r.rate === rate && r.block === block && r.projection === "posts");
    const c = rows.find((r) => r.rate === rate && r.block === block && r.projection === "posts-users");
    if (!a || !b || !c) continue;
    const saving = (x, y) => (x && y ? 1 - y.totalBytes / x.totalBytes : null);
    pairs.push({
      rate, block,
      A: a.totalBytes, B: b.totalBytes, C: c.totalBytes,
      AB: a.totalBytes - b.totalBytes,
      BC: b.totalBytes - c.totalBytes,
      AC: a.totalBytes - c.totalBytes,
      saveB: saving(a, b),
      saveC: saving(a, c),
      p95: { A: a.p95, B: b.p95, C: c.p95 },
      p95diffAC: c.p95 - a.p95,
      failed: { A: a.failed, B: b.failed, C: c.failed },
    });
  }
}

const med = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const i = Math.floor(v.length / 2);
  return v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2;
};
const summary = [];
for (const rate of [...new Set(pairs.map((p) => p.rate))].sort((a, b) => a - b)) {
  const ps = pairs.filter((p) => p.rate === rate);
  summary.push({
    rate,
    blocks: ps.length,
    saveB: { median: med(ps.map((p) => p.saveB)), min: Math.min(...ps.map((p) => p.saveB)), max: Math.max(...ps.map((p) => p.saveB)) },
    saveC: { median: med(ps.map((p) => p.saveC)), min: Math.min(...ps.map((p) => p.saveC)), max: Math.max(...ps.map((p) => p.saveC)) },
    bytes: { A: ps.map((p) => p.A), B: ps.map((p) => p.B), C: ps.map((p) => p.C) },
    p95: { A: ps.map((p) => p.p95.A), B: ps.map((p) => p.p95.B), C: ps.map((p) => p.p95.C) },
  });
}

const lines = ["# PB 论坛列表字段投影实验（3 Mbps）", "", "## 逐轮", ""];
lines.push("| 档 | 块 | 组 | 完成/计划 | rps | list P50/P95 | like P95 | 失败率 | 丢弃 | posts B | users B | 合计 B | edge Mbps | 编码 | overlay |");
lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const r of rows.sort((a, b) => a.rate - b.rate || a.block - b.block || a.projection.localeCompare(b.projection))) {
  lines.push(`| ${r.rate} | ${r.block} | ${r.projection} | ${r.completed}/${r.planned} | ${r.rps} | ${round(r.p50)}/${round(r.p95)} | ${round(r.likeP95)} | ${r.failed == null ? "?" : (r.failed * 100).toFixed(2)}% | ${r.dropped} | ${Math.round(r.postsBytes ?? 0)} | ${Math.round(r.usersBytes ?? 0)} | ${Math.round(r.totalBytes ?? 0)} | ${r.edgeMbps ?? "?"} | ${JSON.stringify(r.encoding)} | ${JSON.stringify(r.overlay)} |`);
}
lines.push("", "## 配对节省", "");
lines.push("| 档 | 块 | A B | B B | C B | A→B | B→C | A→C | A→C 节省 | P95 A/B/C |");
lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const p of pairs) {
  lines.push(`| ${p.rate} | ${p.block} | ${p.A} | ${p.B} | ${p.C} | ${p.AB} | ${p.BC} | ${p.AC} | ${(p.saveC * 100).toFixed(2)}% | ${round(p.p95.A)}/${round(p.p95.B)}/${round(p.p95.C)} |`);
}
lines.push("", "## 汇总（三次配对中位数/范围）", "");
for (const s of summary) {
  lines.push(`- ${s.rate} ops/s：A→B 节省中位 ${pct(s.saveB.median)}（${pct(s.saveB.min)}–${pct(s.saveB.max)}）；A→C 节省中位 ${pct(s.saveC.median)}（${pct(s.saveC.min)}–${pct(s.saveC.max)}）；P95 A ${s.p95.A.join("/")}，B ${s.p95.B.join("/")}，C ${s.p95.C.join("/")}`);
}
await mkdir(dirname(out), { recursive: true });
await writeFile(out, lines.join("\n"));
await writeFile(out.replace(/\.md$/, ".json"), JSON.stringify({ rows, pairs, summary }, null, 2));
console.log(lines.slice(0, 14).join("\n"));

function round(n) {
  return n == null ? "?" : Math.round(n * 100) / 100;
}
function pct(n) {
  return n == null ? "?" : `${(n * 100).toFixed(2)}%`;
}
function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  return res;
}


