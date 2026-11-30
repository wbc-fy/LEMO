/**
 * Redis 缓存实验（契约 §4）：
 *   A. 冷/热对比：FLUSHALL 后连续 3 次列表；再 100 次并发 10 的列表请求（p95 + 命中率）
 *   B. 版本失效：首页缓存预热 → 实验下架接口（version+1）→ 下一次请求必须已消失
 *   C. 仅 TTL 失效：直接改 DB 不递增版本 → 轮询到旧帖消失，记录实际最大滞后
 *   D. Redis 故障：stop redis → 请求仍 200（回源），恢复后再验证
 *
 * 用法：node bench/redis-experiment.mjs [--base http://127.0.0.1:18185]
 * 前置：API 以 LAB_CACHE_ENABLED=true 运行；redis 容器在 lemo-backend-lab-r2-redis-1。
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const base = args.base ?? "http://127.0.0.1:18185";
const redisContainer = args.redis ?? "lemo-backend-lab-r2-redis-1";
const out = args.out ?? "results/redis-experiment.json";
const result = { base, generatedAt: new Date().toISOString(), steps: [] };

const redis = (...cmd) =>
  execFileSync("docker", ["exec", redisContainer, "redis-cli", ...cmd]).toString().trim();
const mysql = (sql) =>
  execFileSync("docker", [
    "compose", "-f", `${labDir}compose.yaml`, "exec", "-T", "mysql",
    "mysql", "-N", "-B", "-ulab", "-plab", "lemo_lab", "-e", sql,
  ]).toString().trim();

/* 选一个非置顶首页帖作为失效演练对象 */
redis("FLUSHALL");
const page = await list();
const target = page.items.find((x) => !x.pinned) ?? page.items[0];
if (!target) throw new Error("首页没有可用的目标帖");
result.target = target.id;

/* A. 冷 / 热 */
redis("FLUSHALL");
const cold = [];
for (let i = 0; i < 3; i++) cold.push(await list());
result.steps.push({
  name: "cold-after-flush",
  durationsMs: cold.map((x) => round(x.ms)),
  cacheHeader: cold.map((x) => x.cache),
  note: "第 1 次应回源 DB；2/3 次应命中 Redis",
});

const stats0 = parseInfo(redis("INFO", "stats"));
// 版本键若不存在，每次请求的 GET version 都会记一次 miss，污染命中率口径；
// 先落 0 并充分预热，再统计纯数据面命中。
redis("SET", "lab:forum:version", "0", "NX");
for (let i = 0; i < 30; i++) await list();
const hot = [];
for (let batch = 0; batch < 20; batch++) {
  hot.push(...(await Promise.all(Array.from({ length: 10 }, () => list()))));
}
const stats1 = parseInfo(redis("INFO", "stats"));
const hits = Number(stats1.keyspace_hits) - Number(stats0.keyspace_hits);
const misses = Number(stats1.keyspace_misses) - Number(stats0.keyspace_misses);
result.steps.push({
  name: "hot-100-requests",
  count: hot.length,
  p50: percentile(hot.map((x) => x.ms), 50),
  p95: percentile(hot.map((x) => x.ms), 95),
  p99: percentile(hot.map((x) => x.ms), 99),
  keyspaceHits: hits,
  keyspaceMisses: misses,
  hitRate: hits + misses ? round(hits / (hits + misses)) : null,
  errors: hot.filter((x) => !x.ok).length,
});

/* B. 版本失效（立即） */
redis("FLUSHALL");
await list();
await list(); // 预热
const unpublishAt = Date.now();
const res = await fetch(`${base}/lab/v1/admin/posts/${encodeURIComponent(target.id)}/unpublish`, {
  method: "POST",
  headers: { "X-Lab-Admin": "lab" },
});
if (!res.ok) throw new Error(`unpublish → ${res.status}`);
let goneAfter = null;
const versionProbe = [];
for (let i = 1; i <= 5; i++) {
  const p = await list();
  const gone = !p.items.some((x) => x.id === target.id);
  versionProbe.push({ attempt: i, gone, ms: round(p.ms) });
  if (gone) {
    goneAfter = i;
    break;
  }
}
result.steps.push({
  name: "version-invalidation",
  goneAfterRequests: goneAfter,
  elapsedMs: Date.now() - unpublishAt,
  probes: versionProbe,
});
mysql(`UPDATE lab_posts SET status='published' WHERE legacy_id='${target.id}'`);
redis("INCR", "lab:forum:version");
redis("FLUSHALL");

/* C. 仅 TTL 失效：直接改库，不递增版本 */
await list();
await list();
const ttlAt = Date.now();
mysql(`UPDATE lab_posts SET status='removed' WHERE legacy_id='${target.id}'`);
let ttlGoneSec = null;
for (let i = 0; i < 80; i++) {
  const p = await list();
  if (!p.items.some((x) => x.id === target.id)) {
    ttlGoneSec = round((Date.now() - ttlAt) / 1000);
    break;
  }
  await sleep(500);
}
result.steps.push({
  name: "ttl-only-staleness",
  goneAfterSec: ttlGoneSec,
  note: "契约允许 ≤25s；超过 25s 视为失败",
  ok: ttlGoneSec != null && ttlGoneSec <= 25,
});
mysql(`UPDATE lab_posts SET status='published' WHERE legacy_id='${target.id}'`);
redis("INCR", "lab:forum:version");
redis("FLUSHALL");

/* D. Redis 故障 */
await list();
const stopAt = Date.now();
execFileSync("docker", ["stop", redisContainer]);
const fault = [];
for (let i = 0; i < 5; i++) fault.push(await list());
result.steps.push({
  name: "redis-down",
  durationsMs: fault.map((x) => round(x.ms)),
  allOk: fault.every((x) => x.ok),
  maxMs: Math.max(...fault.map((x) => x.ms)),
  note: "首个请求最多等 200ms 连接超时，之后 1s 熔断内直接回源",
});
execFileSync("docker", ["start", redisContainer]);
await sleep(2500);
const recover = [];
for (let i = 0; i < 3; i++) recover.push(await list());
result.steps.push({
  name: "redis-recovered",
  statuses: recover.map((x) => (x.ok ? 200 : 500)),
  durationsMs: recover.map((x) => round(x.ms)),
});

await mkdir(`${labDir}results`, { recursive: true });
await writeFile(`${labDir}${out}`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));

async function list() {
  const t0 = performance.now();
  try {
    const res = await fetch(`${base}/lab/v1/forum/posts?limit=20&sort=lastReply`);
    const body = await res.json();
    return { ok: res.ok, ms: performance.now() - t0, items: body.items ?? [], cache: res.headers.get("x-cache") };
  } catch (e) {
    return { ok: false, ms: performance.now() - t0, items: [] };
  }
}

function parseInfo(text) {
  const obj = {};
  for (const line of text.split("\n")) {
    const [k, v] = line.split(":");
    if (k && v) obj[k] = v;
  }
  return obj;
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return round(sorted[idx]);
}

function round(n) {
  return Math.round(n * 100) / 100;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  }
  return res;
}
