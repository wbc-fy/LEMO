/**
 * PB 40 档失败归因：读取 k6 ndjson 的 tagged points，按操作/步骤/状态码/原因汇总，
 * 并与 matrix JSON 的 completed/opsTotal 对账；无法归因的差额单列。
 *
 * 用法：node bench/attribute-pb40.mjs --dirs results/round-2026-11-29/pb40-attr-shared,results/round-2026-11-29/pb40-attr-unique --out docs/pb40-attribution.md
 */
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const dirs = String(args.dirs ?? "").split(",").filter(Boolean).map((d) => resolve(labDir, d));
const out = resolve(labDir, args.out ?? "docs/pb40-attribution.md");
const rows = [];

for (const dir of dirs) {
  const k6Dir = join(dir, "k6");
  const files = (await readdir(k6Dir)).filter((f) => f.endsWith(".ndjson"));
  const matrixFile = (await readdir(dir)).find((f) => f.startsWith("matrix-") && f.endsWith(".json"));
  const matrix = matrixFile ? JSON.parse(await readFile(join(dir, matrixFile), "utf8")) : { runs: [] };
  for (const f of files) {
    const m = /^measured-.*-(\d+)-(\d+)\.ndjson$/.exec(f);
    if (!m) continue;
    const rep = Number(m[2]);
    const run = matrix.runs.find((r) => r.rep === rep) ?? {};
    const counts = new Map();
    for (const line of (await readFile(join(k6Dir, f), "utf8")).split("\n")) {
      if (!line) continue;
      const p = JSON.parse(line);
      if (p.type !== "Point") continue;
      if (!["pb_fail", "pb_step", "list_fail", "overlay_fail"].includes(p.metric)) continue;
      const tags = p.data.tags ?? {};
      const key = [
        p.metric,
        tags.identity ?? "?",
        tags.op ?? "",
        tags.step ?? "",
        tags.status ?? "",
        tags.reason ?? "",
      ].join("|");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const by = (pred) => [...counts.entries()].filter(([k]) => pred(k.split("|"))).reduce((a, [, v]) => a + v, 0);
    const failLike = by(([metric, id, op]) => metric === "pb_fail" && op === "like");
    const failStep = new Map();
    for (const [k, v] of counts) {
      const [metric, identity, op, step, status, reason] = k.split("|");
      if (metric === "pb_fail") {
        const key = `${step || "unknown"}|${status || "?"}|${reason || "unknown"}`;
        failStep.set(key, (failStep.get(key) ?? 0) + v);
      }
    }
    const stepCounts = new Map();
    for (const [k, v] of counts) {
      const [metric, identity, op, step, status] = k.split("|");
      if (metric !== "pb_step") continue;
      const key = `${step}|${status}`;
      stepCounts.set(key, (stepCounts.get(key) ?? 0) + v);
    }
    const failList = by(([metric]) => metric === "list_fail");
    const failOverlay = by(([metric]) => metric === "overlay_fail");
    const totalFail = (run.opsTotal ?? 0) - (run.completed ?? 0);
    const attributed = failLike + failList + failOverlay;
    rows.push({
      arm: basename(dir),
      rep,
      opsTotal: run.opsTotal,
      completed: run.completed,
      totalFail,
      failLike,
      failList,
      failOverlay,
      attributed,
      unclassified: Math.max(0, totalFail - attributed),
      failureRate: run.failedRate,
      steps: Object.fromEntries([...failStep.entries()].sort((a, b) => b[1] - a[1])),
      stepCounts: Object.fromEntries([...stepCounts.entries()].sort()),
      raw: Object.fromEntries([...counts.entries()].filter(([k]) => k.startsWith("pb_fail"))),
    });
  }
}

const lines = ["# PB 40 档失败归因（共享 vs 独立账号）", ""];
lines.push("| 组 | 轮 | ops/完成 | 业务失败 | 点赞失败 | 列表失败 | overlay 失败 | 已归因 | 无法归因 | 失败率 |");
lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const r of rows) {
  lines.push(`| ${r.arm} | ${r.rep} | ${r.opsTotal}/${r.completed} | ${r.totalFail} | ${r.failLike} | ${r.failList} | ${r.failOverlay} | ${r.attributed} | ${r.unclassified} | ${(r.failureRate * 100).toFixed(2)}% |`);
}
lines.push("", "## 点赞失败按步骤/状态/原因", "");
for (const r of rows) {
  const parts = Object.entries(r.steps).map(([k, v]) => `${k}=${v}`).join("; ");
  lines.push(`- ${r.arm} 第 ${r.rep} 轮：${parts || "无"}`);
}
lines.push("", "## 全部点赞 HTTP 步骤/状态（含非失败的 400 冲突）", "");
lines.push("| 组 | 轮 | 步骤/状态计数 |");
lines.push("| --- | --- | --- |");
for (const r of rows) lines.push(`| ${r.arm} | ${r.rep} | ${Object.entries(r.stepCounts).map(([k, v]) => k + "=" + v).join("; ")} |`);
lines.push("", "## 原始计数", "", "```json", JSON.stringify(rows, null, 2), "```");
await mkdir(dirname(out), { recursive: true });
await writeFile(out, lines.join("\n"));
await writeFile(out.replace(/\.md$/, ".json"), JSON.stringify(rows, null, 2));
console.log(lines.slice(0, 12).join("\n"));

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  return res;
}

