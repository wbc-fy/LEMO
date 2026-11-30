/**
 * 压测矩阵执行器（本轮 r2，含 B4/B6/B8 修正）
 *
 * 每轮：恢复数据 → 独立采样进程 → k6（60s 预热 + 180s 采样）→ 汇总 + manifest。
 * 用法：
 *   node bench/run-matrix.mjs --backend java --rates 5,10,20,40 --repeats 1
 *   node bench/run-matrix.mjs --backend pb --rates 40 --pb-simple-filter --repeats 3 \
 *     --round-dir results/round-2026-11-29/d1-pb-tuned
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { evaluateCapacity } from "./lib/capacity.mjs";
import { projectionFields } from "./lib/fields.mjs";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const backend = args.backend ?? "java";
const rates = String(args.rates ?? "5,10,20,40").split(",").map(Number);
const duration = args.duration ?? "3m";
const warmup = args.warmup === "0" ? null : args.warmup ?? "1m";
const repeats = Number(args.repeats ?? 1);
const mix = args.mix ?? "mixed";
const category = args.category ?? "";
const sort = args.sort ?? "lastReply";
const likeShare = args["like-share"] ?? "0.1";
const network = args.network ?? "lemo-backend-lab-r2_default";
const useEdge = args.edge === true || args.edge === "1";
const noSampler = args["no-sampler"] === true;
const projection = args.projection ?? "full";
const resetAlways = args["reset-always"] === true;
const FIELDS = projectionFields(projection);
const roundDir = resolve(labDir, args["round-dir"] ?? "results/round-2026-11-29/matrix");
const benchDir = resolve(labDir, "bench");
const k6Dir = join(roundDir, "k6");
const rawDir = join(roundDir, "raw");
const target = useEdge
  ? { base: backend === "pb" ? "http://edge:8090" : "http://edge:8080", health: backend === "pb" ? "http://127.0.0.1:18190/api/health" : "http://127.0.0.1:18185/lab/v1/health" }
  : { base: backend === "pb" ? "http://pocketbase:8090" : "http://api:8080", health: backend === "pb" ? "http://127.0.0.1:18190/api/health" : "http://127.0.0.1:18185/lab/v1/health" };

await mkdir(k6Dir, { recursive: true });
await mkdir(rawDir, { recursive: true });
await assertNetwork();
await assertHealthy();
const codeHash = await hashTree(join(labDir, "bench"));
const seedHash = (JSON.parse(await readFile(join(labDir, "fixtures/out/meta.json"), "utf8")).sha256)?.posts;
const limits = {
  mysql: "1 CPU / 1024 MiB",
  api: "1 CPU / 704 MiB",
  redis: "0.25 CPU / 128 MiB",
  pocketbase: "2 CPU / 1536 MiB",
  edge: useEdge ? "0.5 CPU / 64 MiB (3 Mbps)" : null,
};
const cacheState = process.env.LAB_CACHE_ENABLED === "true" ? "on" : "off";
const edgeInfo = useEdge ? await preflightEdge() : null;

const runs = [];
console.log(`[matrix] backend=${backend} rates=${rates.join(",")} duration=${duration} warmup=${warmup ?? "off"} repeats=${repeats} round=${roundDir}`);

for (const rate of rates) {
  for (let rep = 1; rep <= repeats; rep++) {
    if (resetAlways || repeats > 1 || rate >= 20) await resetRound(`reset-${backend}-${rate}-${rep}`);
    if (warmup) {
      console.log(`[matrix] warmup rate=${rate} ${warmup}`);
      await runK6({ rate, duration: warmup, runId: `warmup-${backend}-${rate}-${rep}`, measure: false });
    }
    await resetRound(`measured-reset-${backend}-${rate}-${rep}`);
    const runId = `measured-${backend}-${rate}-${rep}`;
    console.log(`[matrix] measure rate=${rate} rep=${rep}/${repeats} ${duration}`);
    const before = edgeInfo ? await edgeStats() : null;
    const sample = await withSampler(runId, () => runK6({ rate, duration, runId, measure: true }));
    const after = edgeInfo ? await edgeStats() : null;
    const summary = JSON.parse(await readFile(resolve(k6Dir, `${runId}.json`), "utf8"));
    const row = extract(summary, rate, rep, sample);
    row.edge = edgeInfo ? edgeDelta(before, after, rate) : null;
    row.manifest = {
      runId,
      backend,
      rate,
      rep,
      startedAt: new Date().toISOString(),
      codeHash,
      seedHash,
      command: process.argv.join(" "),
      indexDdl: "api/src/main/resources/db/migration/V1__init.sql (6 composite indexes)",
      filter: backend === "pb"
        ? `status="published"${args["pb-simple-filter"] ? "" : (args["pb-ad-eq"] ? " && isAd=false" : " && isAd!=true")}${category ? ` && tags~'"${category}"'` : ""}`
        : `status=published && is_ad=0${category ? ` && category=${category}` : ""}`,
      sort,
      fields: backend === "pb" ? (FIELDS.posts || "full row") : "card projection",
      userFields: backend === "pb" ? (FIELDS.users || "full row") : "n/a",
      projection,
      skipTotal: !!args["pb-skip-total"],
      cache: cacheState,
      qdisc: edgeInfo,
      limits,
      vusMax: summary.summary.metrics.vus_max?.values?.max ?? null,
      warmup: warmup ?? "0",
      sample: duration,
      planned: rate * parseDurationSec(duration),
      exitCode: 0,
    };
    runs.push(row);
    await writeFile(resolve(rawDir, `${runId}.row.json`), JSON.stringify(row, null, 2));
    console.log(
      `[matrix] rate=${rate} rep=${rep} listP95=${row.listP95 ?? "-"}ms ttfb95=${row.listTtfbP95 ?? "-"}ms likeP95=${row.likeP95 ?? "-"}ms failed=${(row.failedRate * 100).toFixed(2)}% completed=${row.completed} dropped=${row.droppedIterations} rps=${row.actualRps}`
    );
  }
}

const groups = rates.map((rate) => ({
  rate,
  runs: runs.filter((r) => r.rate === rate),
}));
const verdicts = groups.map((g) => ({
  rate: g.rate,
  rounds: g.runs.length,
  ...evaluateCapacity(g.runs, { planned: g.rate * parseDurationSec(duration) }),
}));
const doc = {
  backend,
  target,
  config: { rates, duration, warmup, repeats, mix, category, sort, likeShare, edge: useEdge, pbSimpleFilter: !!args["pb-simple-filter"],
  pbAdEq: !!args["pb-ad-eq"],
  identityMode: args["identity-mode"] ?? "shared",
  accounts: Number(args.accounts ?? 20), pbSkipTotal: !!args["pb-skip-total"], cache: cacheState },
  generatedAt: new Date().toISOString(),
  runs,
  verdicts,
};
const outFile = resolve(roundDir, `matrix-${backend}.json`);
await writeFile(outFile, JSON.stringify(doc, null, 2));
const csv = toCsv(runs);
await writeFile(resolve(roundDir, `matrix-${backend}.csv`), csv);
console.log(`\n[matrix] → ${outFile}`);
console.log(csv);
for (const v of verdicts) console.log(`[verdict] rate=${v.rate} pass=${v.pass} ${JSON.stringify(v.reasons)}`);

function runK6({ rate, duration: dur, runId, measure }) {
  const env = {
    BACKEND: backend,
    BASE_URL: target.base,
    RATE: String(rate),
    DURATION: dur,
    MIX: mix,
    CATEGORY: category,
    SORT: sort,
    LIKE_SHARE: likeShare,
    RUN_ID: runId,
    PB_SIMPLE_FILTER: args["pb-simple-filter"] ? "1" : "0",
    PB_AD_EQ: args["pb-ad-eq"] ? "1" : "0",
    IDENTITY_MODE: args["identity-mode"] ?? "shared",
    PB_ACCOUNTS: String(args.accounts ?? 20),
    PROJECTION: projection,
    PB_SKIP_TOTAL: args["pb-skip-total"] ? "1" : "0",
  };
  const dockerArgs = ["run", "--rm", "--network", network, "--name", `lemo-lab-k6-${runId}`.slice(0, 60)];
  for (const [k, v] of Object.entries(env)) dockerArgs.push("-e", `${k}=${v}`);
  dockerArgs.push("-v", `${benchDir}:/bench:ro`, "-v", `${k6Dir}:/results`, "grafana/k6:0.54.0", "run", "--out", `json=/results/${runId}.ndjson`, "/bench/forum.js");
  return new Promise((resolvePromise, reject) => {
    const child = spawn("docker", dockerArgs, { stdio: measure ? ["ignore", "inherit", "inherit"] : ["ignore", "ignore", "ignore"] });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`k6 exited ${code} (${runId})`));
      else resolvePromise();
    });
  });
}

async function withSampler(runId, fn) {
  if (noSampler) { await fn(); return []; }
  const out = resolve(rawDir, `sampler-${runId}.jsonl`);
  await rm(out, { force: true });
  const sampler = spawn(process.execPath, [
    resolve(benchDir, "sampler.mjs"),
    "--containers", "lemo-backend-lab-r2-api-1,lemo-backend-lab-r2-mysql-1,lemo-backend-lab-r2-pocketbase-1,lemo-backend-lab-r2-redis-1,lemo-backend-lab-r2-edge-1",
    "--interval", "2000",
    "--out", out,
  ], { stdio: "ignore" });
  try {
    await fn();
  } finally {
    sampler.kill("SIGTERM");
    await sleep(800);
  }
  const lines = await readFile(out, "utf8").catch(() => "");
  const samples = lines.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  await writeFile(resolve(rawDir, `sampler-${runId}.json`), JSON.stringify(samples, null, 2));
  return samples;
}

function extract(summary, rate, rep, samples) {
  const m = summary.summary.metrics;
  const v = (name, key) => m[name]?.values?.[key];
  const opsTotal = v("ops_total", "count") ?? 0;
  const completed = v("ops_completed", "count") ?? 0;
  const peak = {};
  const cpuSeconds = {};
  for (const sample of samples ?? []) {
    for (const [name, c] of Object.entries(sample.containers ?? {})) {
      const short = name.replace("lemo-backend-lab-r2-", "").replace(/-\d+$/, "");
      const p = (peak[short] ??= { cpuPct: 0, memUsedMiB: 0, memPct: 0, samples: 0 });
      p.cpuPct = Math.max(p.cpuPct, c.cpuPct);
      p.memUsedMiB = Math.max(p.memUsedMiB, c.memUsedMiB);
      p.memPct = Math.max(p.memPct, c.memPct);
      p.samples++;
      cpuSeconds[short] = (cpuSeconds[short] ?? 0) + (c.cpuPct / 100) * 2;
    }
  }
  return {
    rate,
    rep,
    planned: rate * parseDurationSec(duration),
    listP50: v("list_duration", "med"),
    listP95: v("list_duration", "p(95)"),
    listP99: v("list_duration", "p(99)"),
    listTtfbP95: v("list_ttfb", "p(95)"),
    listTotalP95: v("list_total", "p(95)"),
    likeP50: v("like_duration", "med"),
    likeP95: v("like_duration", "p(95)"),
    likeTtfbP95: v("like_ttfb", "p(95)"),
    failedRate: v("ops_failed", "rate") ?? 1,
    conflictRate: v("ops_conflict", "rate") ?? 0,
    opsTotal,
    completed,
    listOps: v("list_ops", "count") ?? 0,
    likeOps: v("like_ops", "count") ?? 0,
    actualRps: Number((opsTotal / parseDurationSec(duration)).toFixed(2)),
    successPerSec: Number((completed / parseDurationSec(duration)).toFixed(2)),
    listBytesAvg: v("list_bytes", "avg"),
    postsBytesAvg: v("posts_bytes", "avg"),
    usersBytesAvg: v("users_bytes", "avg"),
    successBytesAvg: v("list_success_bytes", "avg"),
    successBytesP95: v("list_success_bytes", "p(95)"),
    wireBytesAvg: v("list_wire_bytes", "avg"),
    dataReceived: v("data_received", "count"),
    droppedIterations: v("dropped_iterations", "count") ?? 0,
    interrupted: v("iterations", "count") ?? 0,
    peak,
    cpuSeconds,
  };
}

async function resetRound(tag) {
  const out = resolve(rawDir, `${tag}.json`);
  try {
    await exec(process.execPath, [resolve(benchDir, "reset-round.mjs"), "--out", out]);
  } catch (e) {
    console.warn(`[matrix] reset 失败（继续，已完成的 MySQL 部分仍生效）：${e.message}`);
  }
}

async function preflightEdge() {
  const info = await edgeStats();
  if (!info) throw new Error("B8：edge 无 qdisc/不可读，轮次判定无效");
  if (!/3Mbit/i.test(info.qdisc)) throw new Error(`B8：整形参数不是 3Mbit：${info.qdisc}`);
  return info;
}

async function edgeStats() {
  try {
    const out = await exec("docker", ["exec", "lemo-backend-lab-r2-edge-1", "sh", "-c",
      "tc -s qdisc show dev eth0; echo '---TX---'; cat /sys/class/net/eth0/statistics/tx_bytes"]);
    const [qdiscPart, txPart] = out.split("---TX---");
    return { qdisc: qdiscPart.trim(), txBytes: Number(txPart.trim()) };
  } catch {
    return null;
  }
}

function edgeDelta(before, after, rate) {
  const bytes = after && before ? after.txBytes - before.txBytes : null;
  return {
    before,
    after,
    txBytes: bytes,
    durationSec: parseDurationSec(duration),
    mbps: bytes ? Number(((bytes * 8) / 1e6 / parseDurationSec(duration)).toFixed(2)) : null,
    configuredMbps: 3,
    rate,
  };
}

function toCsv(rows) {
  const cols = [
    "rate", "rep", "planned", "opsTotal", "completed", "actualRps", "successPerSec",
    "listP50", "listP95", "listP99", "listTtfbP95", "listTotalP95", "likeP50", "likeP95", "likeTtfbP95",
    "failedRate", "conflictRate", "droppedIterations", "dataReceived", "listBytesAvg", "postsBytesAvg", "usersBytesAvg", "successBytesAvg", "successBytesP95", "wireBytesAvg",
  ];
  const lines = [cols.join(",")];
  for (const r of rows) lines.push(cols.map((c) => r[c] ?? "").join(","));
  return lines.join("\n");
}

async function hashTree(dir) {
  const files = [];
  async function walk(d) {
    for (const name of await readdir(d)) {
      const p = join(d, name);
      const st = await import("node:fs/promises").then((fs) => fs.stat(p));
      if (st.isDirectory()) await walk(p);
      else if (/\.(mjs|js)$/.test(name)) files.push(p);
    }
  }
  await walk(dir);
  files.sort();
  const h = createHash("sha256");
  for (const f of files) h.update(await readFile(f));
  return h.digest("hex");
}

async function assertNetwork() {
  const nets = await exec("docker", ["network", "ls", "--format", "{{.Name}}"]);
  if (!nets.split("\n").includes(network)) throw new Error(`网络 ${network} 不存在`);
}

async function assertHealthy() {
  const ok = await fetch(target.health, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok).catch(() => false);
  if (!ok) throw new Error(`健康检查失败: ${target.health}`);
  if (useEdge) {
    const url = backend === "pb" ? "http://127.0.0.1:18187/api/health" : "http://127.0.0.1:18186/lab/v1/health";
    const edgeOk = await fetch(url, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok).catch(() => false);
    if (!edgeOk) throw new Error(`edge 未就绪: ${url}`);
  }
}

function exec(cmd, cmdArgs) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, cmdArgs, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolvePromise(out) : reject(new Error(`${cmd} → ${code}: ${err}`))));
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseDurationSec(d) {
  const m = /^(\d+)(s|m|h)$/.exec(d);
  if (!m) return 180;
  return Number(m[1]) * (m[2] === "h" ? 3600 : m[2] === "m" ? 60 : 1);
}

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) res[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
  }
  return res;
}










