/**
 * C3 Redis 缓存实验（单实例、真实 MySQL/PB 数据）
 *
 * 覆盖：禁用基线、冷首读、40 并发冷键、200 热读、single-flight、
 * 正常下架、屏障（旧查询晚写）、故障期间下架（旧帖重现）、仅 TTL 滞后、
 * Redis 停机 40 并发回源、恢复后命中。
 *
 * 用法：node bench/redis-suite.mjs --phase pre|post --out results/.../c3-redis-pre.json
 * 前置：API LAB_CACHE_ENABLED=true；redis 容器在跑。
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const base = args.base ?? "http://127.0.0.1:18185";
const phase = args.phase ?? "pre";
const out = resolve(labDir, args.out ?? `results/c3-redis-${phase}.json`);
const compose = resolve(labDir, "compose.yaml");
const redis = (...cmd) => execFileSync("docker", ["exec", "lemo-backend-lab-r2-redis-1", "redis-cli", ...cmd]).toString().trim();
const mysql = (sql) =>
  execFileSync("docker", ["compose", "-f", compose, "exec", "-T", "mysql", "mysql", "-N", "-B", "-ulab", "-plab", "lemo_lab", "-e", sql]).toString().trim();
const admin = { "X-Lab-Admin": "lab" };

const stats = async () => {
  const res = await fetch(`${base}/lab/v1/admin/cache-stats`, { headers: admin });
  if (!res.ok) throw new Error(`cache-stats ${res.status}`);
  return res.json();
};
const list = async (opts = {}) => {
  const t0 = performance.now();
  const headers = opts.delayMs ? { "X-Lab-Cache-Delay-Ms": String(opts.delayMs) } : {};
  const res = await fetch(`${base}/lab/v1/forum/posts?limit=20&sort=lastReply`, { headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ms: performance.now() - t0, items: body.items ?? [] };
};
const unpublish = (legacyId) =>
  fetch(`${base}/lab/v1/admin/posts/${legacyId}/unpublish`, { method: "POST", headers: admin });
const restore = (legacyId) => {
  mysql(`UPDATE lab_posts SET status='published' WHERE legacy_id='${legacyId}'`);
  redis("INCR", "lab:forum:version");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] * 100) / 100;
};

const result = { phase, generatedAt: new Date().toISOString(), steps: {} };
redis("FLUSHALL");
const page = await list();
const target = page.items.find((x) => !x.pinned)?.id ?? page.items[0]?.id;
if (!target) throw new Error("首页没有目标帖");
result.target = target;

/* 1. 冷首读 */
redis("FLUSHALL");
let s0 = await stats();
const cold = [];
for (let i = 0; i < 3; i++) cold.push(await list());
let s1 = await stats();
result.steps.cold = {
  durationsMs: cold.map((x) => Math.round(x.ms)),
  sqlLoads: s1.sqlLoads - s0.sqlLoads,
  hits: s1.hits - s0.hits,
  misses: s1.misses - s0.misses,
};

/* 2. 40 并发冷键（single-flight 检验） */
redis("FLUSHALL");
s0 = await stats();
const cold40 = await Promise.all(Array.from({ length: 40 }, () => list({ delayMs: 500 })));
s1 = await stats();
result.steps.cold40 = {
  requests: cold40.length,
  errors: cold40.filter((x) => x.status !== 200).length,
  sqlLoads: s1.sqlLoads - s0.sqlLoads,
  hits: s1.hits - s0.hits,
  misses: s1.misses - s0.misses,
  p95: pct(cold40.map((x) => x.ms), 95),
  singleFlightPass: s1.sqlLoads - s0.sqlLoads <= 1,
};

/* 3. 200 次热读（10 并发） */
s0 = await stats();
const hot = [];
for (let batch = 0; batch < 20; batch++) hot.push(...(await Promise.all(Array.from({ length: 10 }, () => list()))));
s1 = await stats();
result.steps.hot200 = {
  requests: hot.length,
  errors: hot.filter((x) => x.status !== 200).length,
  hits: s1.hits - s0.hits,
  sqlLoads: s1.sqlLoads - s0.sqlLoads,
  p50: pct(hot.map((x) => x.ms), 50),
  p95: pct(hot.map((x) => x.ms), 95),
};

/* 4. 正常下架：预热后下架，1 个请求内消失 */
redis("FLUSHALL");
await list();
await list();
const normalGone = await (async () => {
  const res = await unpublish(target);
  if (!res.ok) throw new Error(`unpublish ${res.status}`);
  const t0 = Date.now();
  for (let i = 1; i <= 5; i++) {
    const p = await list();
    if (!p.items.some((x) => x.id === target)) return { requests: i, ms: Date.now() - t0 };
  }
  return { requests: null, ms: Date.now() - t0 };
})();
result.steps.normalUnpublish = normalGone;
restore(target);

/* 5. 屏障：旧查询在下架前读出、下架后才写缓存 */
redis("FLUSHALL");
const barrier = Promise.all([list({ delayMs: 900 }), sleep(150).then(() => unpublish(target))]);
const [barrierRead] = await barrier;
await sleep(1200);
const afterBarrier = await list();
result.steps.barrier = {
  staleReadSawTarget: barrierRead.items.some((x) => x.id === target),
  afterBarrierHasTarget: afterBarrier.items.some((x) => x.id === target),
  pass: !afterBarrier.items.some((x) => x.id === target),
};
if (!afterBarrier.items.some((x) => x.id === target)) {
  // 下架接口已生效；恢复
}
restore(target);

/* 6. 故障期间下架：热键 → pause redis → 下架 → unpause → 读 */
redis("FLUSHALL");
await list();
await list();
const warmVersion = (await stats()).version;
const warmKeys = redis("KEYS", "lab:forum:*").split("\\n").filter(Boolean);
const warmKey = warmKeys.find((k) => k.includes(":all:lastReply:20")) ?? `lab:forum:v${warmVersion}:all:lastReply:20`;
result.steps.faultUnpublishDebug = { warmVersion, warmKeys, warmKey, warmTtl: Number(redis("TTL", warmKey)) };
const ttlBefore = Number(redis("TTL", warmKey));
redis("EXPIRE", warmKey, 120); // 延长热键寿命，给故障恢复留观察窗
redis("CLIENT", "KILL", "TYPE", "normal");
execFileSync("docker", ["pause", "lemo-backend-lab-r2-redis-1"]);
await sleep(300);
const faultUnpublish = await unpublish(target);
await sleep(500);
execFileSync("docker", ["unpause", "lemo-backend-lab-r2-redis-1"]);
execFileSync("docker", ["restart", "lemo-backend-lab-r2-api-1"]);
for (let i = 0; i < 60; i++) {
  await sleep(1000);
  try { if ((await fetch(`${base}/lab/v1/health`)).ok) break; } catch { }
}
await sleep(1000);
const faultReads = [];
let reappear = 0;
for (let i = 0; i < 30; i++) {
  const p = await list();
  const has = p.items.some((x) => x.id === target);
  if (has) reappear++;
  if (i < 6 || has) faultReads.push({ i: i + 1, hasTarget: has, ms: Math.round(p.ms) });
  await sleep(1000);
}
const versionAfter = redis("GET", "lab:forum:version");
const keysAfter = redis("KEYS", "lab:forum:*").split("\\n").filter(Boolean);
result.steps.faultUnpublish = {
  unpublishStatus: faultUnpublish.status,
  versionAfter,
  keysAfter,
  ttlAtWarm: Number.isFinite(ttlBefore) ? ttlBefore : null,
  reappearCount: reappear,
  reads: faultReads,
  pass: reappear === 0,
};
restore(target);

/* 7. 仅 TTL：直接改库，不递增版本 */
redis("FLUSHALL");
await list();
await list();
const keys = redis("KEYS", "lab:forum:*").split("\\n").filter(Boolean);
const key = keys.find((k) => k.includes(":all:lastReply:20")) ?? keys[0];
const ttlAtStart = key ? Number(redis("TTL", key)) : null;
const ttlStartAt = Date.now();
mysql(`UPDATE lab_posts SET status='removed' WHERE legacy_id='${target}'`);
let ttlGoneSec = null;
const pollMs = 250;
for (let i = 0; i < 160; i++) {
  const p = await list();
  if (!p.items.some((x) => x.id === target)) {
    ttlGoneSec = Math.round(((Date.now() - ttlStartAt) / 1000) * 100) / 100;
    break;
  }
  await sleep(pollMs);
}
result.steps.ttlOnly = { ttlAtStart, pollMs, goneAfterSec: ttlGoneSec, pass: ttlGoneSec != null && ttlGoneSec <= 25 };
restore(target);

/* 8. Redis 停机 40 并发回源 + 恢复后命中 */
execFileSync("docker", ["pause", "lemo-backend-lab-r2-redis-1"]);
s0 = await stats();
const fallback = await Promise.all(Array.from({ length: 40 }, () => list()));
s1 = await stats();
execFileSync("docker", ["unpause", "lemo-backend-lab-r2-redis-1"]);
execFileSync("docker", ["restart", "lemo-backend-lab-r2-api-1"]);
for (let i = 0; i < 60; i++) { await sleep(1000); try { if ((await fetch(`${base}/lab/v1/health`)).ok) break; } catch { } }
redis("FLUSHALL");
const recover = [];
for (let i = 0; i < 5; i++) recover.push(await list());
result.steps.redisDown = {
  requests: fallback.length,
  statuses: [...new Set(fallback.map((x) => x.status))],
  p95: pct(fallback.map((x) => x.ms), 95),
  sqlLoads: s1.sqlLoads - s0.sqlLoads,
  recoverStatuses: recover.map((x) => x.status),
};

// 恢复现场
mysql(`UPDATE lab_posts SET status='published' WHERE legacy_id='${target}'`);
redis("INCR", "lab:forum:version");
redis("FLUSHALL");
result.final = { targetPublished: mysql(`SELECT status FROM lab_posts WHERE legacy_id='${target}'`), cacheEnabled: (await stats()).enabled };

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  }
  return res;
}









