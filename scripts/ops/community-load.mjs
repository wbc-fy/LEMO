// 仅允许独立本机端口，固定只读路径，禁止跟随跳转。
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

export function origin(port) {
  const n = Number(port);
  if (!Number.isInteger(n) || n < 1024 || n > 65535 || [3000, 8090].includes(n))
    throw Error("请指定独立测试服务端口，禁止使用日常开发端口");
  return "http://127.0.0.1:" + n;
}

export async function sample(url, count, concurrency, validate, budget) {
  let next = 0, failed = 0, bytes = 0;
  const times = [];
  const start = performance.now();
  async function run() {
    while (next++ < count) {
      const before = performance.now();
      try {
        const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(6000) });
        const text = await response.text();
        if (!response.ok || !validate(text)) throw Error();
        bytes += Buffer.byteLength(text);
        times.push(performance.now() - before);
      } catch { failed++; }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, run));
  times.sort((a,b) => a-b);
  const percentile = p => Math.ceil(times[Math.ceil(times.length * p) - 1] ?? 0);
  return { count, concurrency, failed, bytes, p50: percentile(.5), p95: percentile(.95),
    p99: percentile(.99), successPerSecond: Math.round(times.length * 1000 / (performance.now() - start)),
    pass: !failed && percentile(.95) <= budget, budget };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const web = origin(process.argv[2]), pb = origin(process.argv[3]);
  const results = [];
  for (const [route, url, check, budget] of [
    ["ready", web + "/api/ready", text => JSON.parse(text).ready === true, 500],
    ["posts", pb + "/api/collections/posts/records?perPage=20&sort=-created&skipTotal=1", text => JSON.parse(text).items.length > 0, 1000],
    ["home", web + "/", text => text.includes("/_next/static/") && !text.includes('id="__next_error__"'), 2500],
  ]) {
    for (const concurrency of [2, 6, 12]) {
      const result = await sample(url, concurrency * 5, concurrency, check, budget);
      results.push({ route, ...result });
      if (!result.pass) break;
    }
  }
  console.log(JSON.stringify(results, null, 2));
  if (results.some(r => !r.pass)) process.exitCode = 1;
}
