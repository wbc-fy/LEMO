// 仅从标准输入消费 Caddy 的 JSON 行，不保留原始日志。用法见 docs/perf/database-capacity.md。
import { pathToFileURL } from "node:url";
import { TextDecoder } from "node:util";

// 路由标签全部固定。访问日志没有请求体，无法在互动写入中区分点赞和收藏。
function groupFor(method, uri) {
  const path = uri.split("?", 1)[0].replace(/\/$/, "");
  if (method === "GET") {
    if (path === "/api/collections/posts/records") return "posts.list.read";
    if (path === "/api/collections/user_interactions/records") return "posts.interactions.read";
    if (path === "/api/lemo/author-posts") return "posts.author.read";
    if (path === "/api/search/kits") return "kits.catalog.read";
    if (path === "/api/collections/mod_parts/records") return "parts.list.read";
    if (path === "/api/lemo/cabinet/showcase") return "cabinet.showcase.read";
  }
  if (method === "POST") {
    if (path === "/api/collections/user_interactions/records") return "posts.interactions.write";
    if (path === "/api/search/kits") return "kits.search.read";
    if (path === "/api/lemo/designers/query") return "designers.read";
  }
  if (method === "DELETE" && /^\/api\/collections\/user_interactions\/records\/[\w-]{1,64}$/.test(path))
    return "posts.interactions.write";
  if (method === "PUT" && path === "/api/lemo/cabinet/stage") return "cabinet.stage.write";
  const cabinet = /^\/api\/collections\/(?:owned_models|virtual_collectibles|collection_sets)\/records(\/[\w-]{1,64})?$/.exec(path);
  if (cabinet) {
    if (method === "GET") return "cabinet.items.read";
    if (cabinet[1] ? method === "PATCH" || method === "DELETE" : method === "POST") return "cabinet.items.write";
  }
}

function timeWindow(args, now) {
  const flags = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    if (!["--minutes", "--until"].includes(flag) || flags.has(flag) || !args[i + 1]) return;
    flags.set(flag, args[i + 1]);
  }
  const minutes = flags.get("--minutes") ?? "15";
  if (!/^[1-9]\d{0,3}$/.test(minutes) || Number(minutes) > 1440) return;
  const until = flags.get("--until");
  if (until && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(until)) return;
  const end = until ? Date.parse(until) : now;
  if (!Number.isFinite(end) || (until && new Date(end).toISOString() !== until.replace("Z", ".000Z"))) return;
  const seconds = Number(minutes) * 60;
  return { from: end / 1000 - seconds, until: end / 1000, seconds };
}

// 先限字节再解码，超长行跳过至换行，防止分块或无换行的输入撑满内存。
async function* lines(input) {
  const line = Buffer.alloc(64 * 1024);
  let size = 0;
  for await (const chunk of input) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    let start = 0;
    while (start < data.length) {
      const newline = data.indexOf(10, start);
      const end = newline < 0 ? data.length : newline;
      if (size + end - start <= line.length) data.copy(line, size, start, end);
      size += end - start;
      if (newline < 0) break;
      yield size > line.length ? null : line.subarray(0, size);
      size = 0;
      start = end + 1;
    }
  }
  if (size) yield size > line.length ? null : line.subarray(0, size);
}

function counters() {
  return { count: 0, http4xx: 0, http5xx: 0, http429: 0, bins: new Map() };
}

function observe(stats, status, ms) {
  stats.count++;
  if (status >= 500) stats.http5xx++;
  else if (status >= 400) stats.http4xx++;
  if (status === 429) stats.http429++;
  stats.bins.set(ms, (stats.bins.get(ms) ?? 0) + 1);
}

function summarize({ count, http4xx, http5xx, http429, bins }, seconds) {
  const sorted = [...bins].sort(([a], [b]) => a - b);
  function percentile(p) {
    let remaining = Math.ceil(count * p / 100);
    for (const [ms, n] of sorted) if ((remaining -= n) <= 0) return ms;
    return null;
  }
  return {
    count, http4xx, http5xx, http429, requestsPerSecond: count / seconds,
    failureRate: count ? (http4xx + http5xx) / count : null,
    p50Ms: percentile(50), p95Ms: percentile(95), p99Ms: percentile(99),
  };
}

/** @param {string[]} args */
export async function apiLatency(input, args = [], now = Date.now()) {
  const window = timeWindow(args, now);
  if (!window) return { version: 1, state: "invalid_options" };
  if (input?.isTTY) return { version: 1, state: "input_error" };
  const groups = new Map();
  const total = counters();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let malformed = 0, ignored = 0, outside = 0;
  try {
    for await (const bytes of lines(input)) {
      if (!bytes) { malformed++; continue; }
      let row;
      try { row = JSON.parse(decoder.decode(bytes)); }
      catch { malformed++; continue; }
      const { ts, request, status, duration } = row ?? {};
      if (!Number.isFinite(ts) || ts <= 0 || !Number.isFinite(duration) || duration < 0 ||
          !Number.isInteger(status) || status < 100 || status > 599 ||
          typeof request?.method !== "string" || typeof request.uri !== "string") {
        malformed++;
        continue;
      }
      if (ts < window.from || ts >= window.until) { outside++; continue; }
      const group = groupFor(request.method, request.uri);
      if (!group) { ignored++; continue; }
      // Caddy 的耗时单位为秒。微秒取整后保留三位有效数字，桶数与请求数无关。
      const micros = Math.round(duration * 1e6);
      if (!Number.isSafeInteger(micros)) { malformed++; continue; }
      const ms = Number((micros / 1000).toPrecision(3));
      if (!groups.has(group)) groups.set(group, counters());
      observe(groups.get(group), status, ms);
      observe(total, status, ms);
    }
  } catch {
    // 输入中断时禁止把半份数据误认为完整报告，也不泄漏输入源的异常内容。
    return { version: 1, state: "input_error" };
  }
  return {
    version: 1, state: !total.count ? "empty" : malformed ? "partial" : "measured",
    window, malformed, ignored, outside, total: summarize(total, window.seconds),
    groups: Object.fromEntries([...groups].map(([key, stats]) => [key, summarize(stats, window.seconds)])),
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const report = await apiLatency(process.stdin, process.argv.slice(2));
  console.log(JSON.stringify(report));
  process.exitCode = report.state === "measured" ? 0 : report.total ? 1 : 2;
}
