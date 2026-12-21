/**
 * 性能基准（P2 最后一批）：设计师聚合 / 并发搜索 / 写入竞争。
 *
 * 只测**真实** PocketBase + 真实 HTTP，不猜测：
 *   1. 设计师聚合：在不同数据规模下跑 N 次 /api/lemo/designers/query，给 p50/p95；
 *   2. 并发搜索：同一关键词 20 并发，观察 p95 与失败数；
 *   3. 写入竞争：20 并发创建 mod_parts，验证无丢失（条数 == 成功数）与耗时。
 *
 * 用法：
 *   PB_BINARY=./backend/pocketbase.exe node scripts/bench-ops.mjs [--parts 400] [--workers 40]
 * 输出：JSON 一行（便于贴进 PR/CHANGELOG）。
 */
import { spawnTestPocketBase } from "./lib/test-pocketbase.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pbBin = process.env.PB_BINARY || path.join(root, "backend", process.platform === "win32" ? "pocketbase.exe" : "pocketbase");
const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const PARTS = Number(arg("parts", "400"));
const DESIGNERS = Number(arg("workers", "40"));
const PORT = Number(arg("port", "18141"));
const EMAIL = "bench@lemo.invalid";
const PASS = "bench-pass-123456";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lemo-bench-"));
const migrationsDir = path.join(root, "backend", "pb_migrations");
const hooksDir = path.join(root, "backend", "pb_hooks");
const pb = (args) => spawnSync(pbBin, args, { windowsHide: true, encoding: "utf8", timeout: 180000 });

pb(["migrate", "up", `--dir=${dir}`, `--migrationsDir=${migrationsDir}`]);
pb(["superuser", "upsert", EMAIL, PASS, `--dir=${dir}`, `--migrationsDir=${migrationsDir}`]);

const proc = spawnTestPocketBase(pbBin, EMAIL, [`--http=127.0.0.1:${PORT}`, `--dir=${dir}`, `--migrationsDir=${migrationsDir}`, `--hooksDir=${hooksDir}`], {
  stdio: "ignore",
});
const base = `http://127.0.0.1:${PORT}`;

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]);
};
const timeIt = async (fn) => {
  const t0 = performance.now();
  const out = await fn();
  return { ms: performance.now() - t0, out };
};

async function main() {
  for (let i = 0; i < 120; i += 1) {
    try {
      const r = await fetch(base + "/api/health");
      if (r.ok) break;
    } catch {
      /* 启动中 */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  const auth = await (
    await fetch(base + "/api/collections/_superusers/auth-with-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: EMAIL, password: PASS }),
    })
  ).json();
  const H = { "Content-Type": "application/json", Authorization: auth.token };
  const pw = "bench-user-pass-123";

  /* 播种：DESIGNERS 位作者，PARTS 件作品（含少量草稿） */
  const authors = [];
  const seedT0 = performance.now();
  for (let i = 0; i < DESIGNERS; i += 1) {
    const res = await fetch(base + "/api/collections/users/records", {
      method: "POST",
      headers: H,
      body: JSON.stringify({
        handle: `bench_${i}`,
        name: `基准设计师${i}`,
        password: pw,
        passwordConfirm: pw,
        verified: true,
      }),
    });
    const body = await res.json();
    if (res.status !== 200) throw new Error("播种用户失败: " + JSON.stringify(body));
    authors.push(body.id);
  }
  for (let i = 0; i < PARTS; i += 1) {
    const author = authors[i % authors.length];
    const published = i % 7 !== 0;
    const res = await fetch(base + "/api/collections/mod_parts/records", {
      method: "POST",
      headers: H,
      body: JSON.stringify({
        authorId: author,
        title: `基准作品 ${i}`,
        glbKey: `mod-parts/${author}/bench-${i}.glb`,
        status: published ? "published" : "hidden",
        license: "online",
      }),
    });
    if (res.status !== 200) throw new Error("播种作品失败: " + JSON.stringify(await res.json()));
  }
  const seedMs = Math.round(performance.now() - seedT0);

  const query = async (body) => {
    const r = await fetch(base + "/api/lemo/designers/query", { method: "POST", headers: H, body: JSON.stringify(body) });
    if (!r.ok) throw new Error("聚合查询失败 status=" + r.status);
    return r.json();
  };

  /* 1) 设计师聚合：冷启动 + 稳态 */
  const cold = await timeIt(() => query({ page: 1, perPage: 20, sort: "recommend" }));
  const warm1 = [];
  for (let i = 0; i < 20; i += 1) warm1.push((await timeIt(() => query({ page: 1, perPage: 20, sort: "recommend" }))).ms);
  const keywordTimes = [];
  for (let i = 0; i < 10; i += 1) {
    keywordTimes.push((await timeIt(() => query({ page: 1, perPage: 20, keyword: "基准设计师1", sort: "works" }))).ms);
  }

  /* 2) 并发搜索：20 并发同关键词 */
  const concTimes = [];
  const concStart = performance.now();
  const concResults = await Promise.allSettled(
    Array.from({ length: 20 }, async () => {
      const t = performance.now();
      const out = await query({ page: 1, perPage: 20, keyword: "基准", sort: "recommend" });
      concTimes.push(performance.now() - t);
      return out;
    })
  );
  const concMs = Math.round(performance.now() - concStart);
  const concFailed = concResults.filter((r) => r.status === "rejected").length;

  /* 3) 写入竞争：专用作者（每作者容量上限 20 件，共用作者会得到"容量拒绝"假失败） */
  const raceAuthorRes = await fetch(base + "/api/collections/users/records", {
    method: "POST",
    headers: H,
    body: JSON.stringify({ handle: "bench_race", name: "并发写入作者", password: pw, passwordConfirm: pw, verified: true }),
  });
  const raceAuthor = (await raceAuthorRes.json()).id;
  const writeStart = performance.now();
  const writes = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) =>
      fetch(base + "/api/collections/mod_parts/records", {
        method: "POST",
        headers: H,
        body: JSON.stringify({
          authorId: raceAuthor,
          title: `并发写入 ${i}`,
          glbKey: `mod-parts/${raceAuthor}/race-${i}.glb`,
          status: "hidden",
          license: "online",
        }),
      }).then((r) => r.status)
    )
  );
  const writeMs = Math.round(performance.now() - writeStart);
  const writeOk = writes.filter((r) => r.status === "fulfilled" && r.value === 200).length;

  /* 4) 混合负载：搜索与写入**真正同时**跑（各 15 并发，交错发起）
     写入用独立作者：作者容量 20 件/人，共用作者会得到"容量拒绝"假失败 */
  const mixedAuthorRes = await fetch(base + "/api/collections/users/records", {
    method: "POST",
    headers: H,
    body: JSON.stringify({ handle: "bench_mixed", name: "混合负载作者", password: pw, passwordConfirm: pw, verified: true }),
  });
  const mixedAuthor = (await mixedAuthorRes.json()).id;
  const mixedSearch = [];
  const mixedWrite = [];
  const mixedStart = performance.now();
  const mixed = await Promise.allSettled([
    ...Array.from({ length: 15 }, async () => {
      const t = performance.now();
      const out = await query({ page: 1, perPage: 20, keyword: "基准", sort: "recommend" });
      mixedSearch.push(performance.now() - t);
      return out;
    }),
    ...Array.from({ length: 15 }, async (_, i) => {
      const t = performance.now();
      const res = await fetch(base + "/api/collections/mod_parts/records", {
        method: "POST",
        headers: H,
        body: JSON.stringify({
          authorId: mixedAuthor,
          title: `混合写入 ${i}`,
          glbKey: `mod-parts/${mixedAuthor}/mixed-${i}.glb`,
          status: "hidden",
          license: "online",
        }),
      });
      mixedWrite.push(performance.now() - t);
      return res.status;
    }),
  ]);
  const mixedMs = Math.round(performance.now() - mixedStart);
  const mixedFailed = mixed.filter((r) => r.status === "rejected" || (r.status === "fulfilled" && r.value !== 200 && typeof r.value === "number")).length;
  const mixedPersisted = (
    await (
      await fetch(
        base + "/api/collections/mod_parts/records?perPage=1&filter=" + encodeURIComponent(`authorId="${mixedAuthor}"`),
        { headers: H }
      )
    ).json()
  ).totalItems;

  /* 5) 总条数校验（写入竞争无丢失） */
  const totalRes = await fetch(base + "/api/collections/mod_parts/records?perPage=1", { headers: H });
  const total = (await totalRes.json()).totalItems;
  /* 并发写入后专用作者自己的条数就是真实落库数（应等于 writeOk） */
  const raceCount = (
    await (
      await fetch(
        base + "/api/collections/mod_parts/records?perPage=1&filter=" + encodeURIComponent(`authorId="${raceAuthor}"`),
        { headers: H }
      )
    ).json()
  ).totalItems;

  const out = {
    seeded: { designers: DESIGNERS, parts: PARTS, seedMs, totalRows: total },
    designersQuery: {
      coldMs: Math.round(cold.ms),
      p50Ms: pct(warm1, 50),
      p95Ms: pct(warm1, 95),
      keywordP50Ms: pct(keywordTimes, 50),
      keywordP95Ms: pct(keywordTimes, 95),
      returnedDesigners: cold.out.designers.length,
      totalItems: cold.out.totalItems,
    },
    concurrentSearch: { fanout: 20, wallMs: concMs, failed: concFailed, p50Ms: pct(concTimes, 50), p95Ms: pct(concTimes, 95) },
    writeContention: { fanout: 20, wallMs: writeMs, ok: writeOk, failed: 20 - writeOk, persisted: raceCount },
    mixedLoad: {
      searchFanout: 15,
      writeFanout: 15,
      wallMs: mixedMs,
      searchP50Ms: pct(mixedSearch, 50),
      searchP95Ms: pct(mixedSearch, 95),
      writeP95Ms: pct(mixedWrite, 95),
      failed: mixedFailed,
      persistedRows: mixedPersisted,
    },
    env: { node: process.version, platform: process.platform, arch: process.arch },
  };
  console.log(JSON.stringify(out, null, 2));
}

try {
  await main();
} finally {
  proc.kill();
  await new Promise((r) => setTimeout(r, 400));
  fs.rmSync(dir, { recursive: true, force: true });
}
