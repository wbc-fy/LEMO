/**
 * PB 内存探针：受控 10 并发持续拉首页，采样容器 RSS，判断 OOM 是否可复现。
 *
 * 用法：node bench/pb-mem-probe.mjs [--concurrency 10] [--seconds 60]
 * 前置：PocketBase 在 18190，种子已装载。
 */
import { execFileSync } from "node:child_process";

const args = parseArgs(process.argv.slice(2));const conc = Number(args.concurrency ?? 10);
const seconds = Number(args.seconds ?? 60);
const base = args.base ?? "http://127.0.0.1:18190";
const container = args.container ?? "lemo-backend-lab-r2-pocketbase-1";
const filter = args.filter ?? 'status="published" && isAd!=true';
const sort = "-pinned,-lastReplyTime";

const mem = [];
const lat = [];
const errors = [];
let requests = 0;
const deadline = Date.now() + seconds * 1000;

const sampler = setInterval(() => {
  try {
    const out = execFileSync("docker", ["stats", "--no-stream", "--format", "{{.MemUsage}}|{{.MemPerc}}", container]).toString().trim();
    const [usage, pct] = out.split("|");
    mem.push({ t: Math.round((Date.now() - (deadline - seconds * 1000)) / 1000), usage, pct: Number(pct.replace("%", "")) });
  } catch {
    mem.push({ error: "container gone" });
  }
}, 2000);

await Promise.all(
  Array.from({ length: conc }, async () => {
    while (Date.now() < deadline) {
      const t0 = performance.now();
      try {
        const qs = new URLSearchParams({ page: "1", perPage: "20", filter, sort });
        if (args["skip-total"]) qs.set("skipTotal", "1");
        const res = await fetch(`${base}/api/collections/posts/records?${qs}`);
        lat.push(performance.now() - t0);
        if (!res.ok) errors.push(res.status);
        await res.arrayBuffer();
        requests++;
      } catch (e) {
        errors.push(String(e));
      }
    }
  })
);
clearInterval(sampler);

let oom = null;
try {
  const inspect = execFileSync("docker", ["inspect", container, "--format", "{{.State.OOMKilled}}|{{.State.ExitCode}}|{{.State.Status}}"]).toString().trim();
  oom = inspect;
} catch {
  oom = "container-missing";
}

const sorted = lat.sort((a, b) => a - b);
const p = (q) => (sorted.length ? Math.round(sorted[Math.ceil((q / 100) * sorted.length) - 1]) : null);
console.log(JSON.stringify({
  concurrency: conc,
  seconds,
  requests,
  errors: errors.length,
  errorSample: errors.slice(0, 5),
  p50: p(50),
  p95: p(95),
  maxLatency: sorted.length ? Math.round(sorted.at(-1)) : null,
  memSamples: mem,
  peakMemPct: Math.max(...mem.map((x) => x.pct ?? 0)),
  oom,
}, null, 2));

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  }
  return res;
}
