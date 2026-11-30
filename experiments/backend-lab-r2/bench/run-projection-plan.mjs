/**
 * 投影主矩阵执行器：A/B/C × 5/10/20，3 个配对块（ABC/BCA/CAB），
 * 每轮 60s 预热 + 180s 采样；每档先 30s 探针；OOM 即停该档。
 * 边界 30/40 仅在 C@20 三轮全通过时探测。
 *
 * 用法：node bench/run-projection-plan.mjs --out results/projection/plan
 */
import { spawnSync } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const outDir = resolve(labDir, args.out ?? "results/projection/plan");
const rates = String(args.rates ?? "5,10,20").split(",").map(Number);
const logFile = resolve(outDir, "plan-log.jsonl");
await mkdir(outDir, { recursive: true });

const log = async (entry) => appendFile(logFile, JSON.stringify(entry) + "\n");
const plan = [];
let boundary = false;

async function run({ rate, projection, block, warmup = "1m", duration = "3m" }) {
  const dir = resolve(outDir, `edge-${rate}-block${block}-${projection}`);
  const cmd = [
    resolve(labDir, "bench/run-matrix.mjs"),
    "--backend", "pb", "--edge", "--pb-ad-eq", "--identity-mode", "unique",
    "--projection", projection, "--rates", String(rate),
    "--warmup", warmup, "--duration", duration, "--repeats", "1", "--reset-always",
    "--round-dir", dir,
  ];
  const started = new Date().toISOString();
  const r = spawnSync(process.execPath, cmd, { cwd: labDir, encoding: "utf8" });
  const entry = {
    rate, projection, block, dir: dir.replace(labDir + "\\", ""),
    started, exitCode: r.status,
    tail: (r.stderr || r.stdout || "").trim().split("\n").slice(-3).join("\n"),
  };
  try {
    const doc = JSON.parse(await readFile(resolve(dir, "matrix-pb.json"), "utf8"));
    const row = doc.runs?.[0];
    entry.metrics = row ? { completed: row.completed, planned: row.planned, failedRate: row.failedRate, p95: row.listP95, bytes: row.successBytesAvg } : null;
  } catch { entry.metrics = null; }
  await log(entry);
  plan.push(entry);
  if (r.status !== 0) {
    const health = spawnSync("docker", ["inspect", "lemo-backend-lab-r2-pocketbase-1", "--format", "{{.State.OOMKilled}}|{{.State.ExitCode}}"], { encoding: "utf8" });
    entry.pb = health.stdout.trim();
    await log({ type: "health", rate, projection, pb: entry.pb });
  }
  if (r.status !== 0) return false;
  if (!entry.metrics) return false;
  if (entry.metrics.failedRate >= 0.01) return false;
  if (!(entry.metrics.completed > 0)) return false;
  return true;
}

outer: for (const rate of rates) {
  // 短探针：C 组 30s，先排除 OOM
  const probeOk = await run({ rate, projection: "posts-users", block: 0, warmup: "0", duration: "30s" });
  if (!probeOk) {
    await log({ type: "stop-rate", rate, reason: "probe-failed" });
    break;
  }
  const orders = [["full", "posts", "posts-users"], ["posts", "posts-users", "full"], ["posts-users", "full", "posts"]];
  for (let b = 0; b < orders.length; b++) {
    for (const projection of orders[b]) {
      const ok = await run({ rate, projection, block: b + 1 });
      if (!ok) {
        await log({ type: "stop-rate", rate, reason: `failed-${projection}-block${b + 1}` });
        break outer;
      }
    }
  }
  if (rate === 20) {
    const c = plan.filter((x) => x.rate === 20 && x.projection === "posts-users" && x.block >= 1);
    boundary = c.length === 3 && c.every((x) => x.exitCode === 0 && x.metrics && x.metrics.p95 <= 300 && x.metrics.failedRate < 0.01 && x.metrics.completed >= x.metrics.planned * 0.99);
  }
}

if (boundary) {
  for (const rate of [30, 40]) {
    const probeOk = await run({ rate, projection: "posts-users", block: 9, warmup: "0", duration: "30s" });
    if (!probeOk) break;
    for (let b = 1; b <= 3; b++) {
      if (!(await run({ rate, projection: "posts-users", block: b }))) break;
    }
  }
}

await writeFile(resolve(outDir, "plan.json"), JSON.stringify({ generatedAt: new Date().toISOString(), boundary, runs: plan }, null, 2));
console.log(`[plan] runs=${plan.length} boundary=${boundary}`);

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  return res;
}


