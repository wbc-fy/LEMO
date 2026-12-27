import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { apiLatency } from "../../scripts/perf/api-latency.mjs";

const end = "2026-12-27T09:00:00Z";
const now = Date.parse(end);
const ts = now / 1000 - 1;
const posts = "/api/collections/posts/records";
const secret = "禁止回显的私密数据";
const args = ["--minutes", "1", "--until", end];
function line(method = "GET", uri = posts, status = 200, extra = {}) {
  return JSON.stringify({
    ts, status, duration: 0.012, request: { method, uri, headers: { Authorization: secret } }, ...extra,
  });
}

describe("Caddy 接口耗时汇总", () => {
  it("半开窗、最近秩分位数和整窗吞吐包含失败请求，429 只计一次", async () => {
    const samples = Array.from({ length: 100 }, (_, i) =>
      line("GET", posts, [429, 400, 500][i] ?? 200, { duration: (100 - i) / 1000, ts: ts - 59 }));
    samples.push(line("GET", posts, 200, { ts: ts + 1 }), line("GET", posts, 200, { ts: ts - 59.1 }));
    const summary = { count: 100, http4xx: 2, http5xx: 1, http429: 1, failureRate: 0.03,
      requestsPerSecond: 100 / 60, p50Ms: 50, p95Ms: 95, p99Ms: 99 };
    expect(await apiLatency(Readable.from([samples.join("\r\n")]), args)).toMatchObject({
      version: 1, state: "measured", window: { from: ts - 59, until: ts + 1, seconds: 60 },
      malformed: 0, outside: 2, ignored: 0, total: summary, groups: { "posts.list.read": summary },
    });
  });

  it("只保留固定路由标签，不把 POST 查询当写入，不输出任何输入字段", async () => {
    const data = [
      line("GET", posts + "?filter=" + secret),
      line("POST", "/api/collections/user_interactions/records"),
      line("DELETE", "/api/collections/user_interactions/records/privateId"),
      line("GET", "/api/collections/owned_models/records"),
      line("PATCH", "/api/collections/virtual_collectibles/records/privateId"),
      line("POST", "/api/lemo/designers/query"),
      line("POST", "/api/search/kits/"),
      line("GET", "/api/search/kits?catalog=1"),
      line("GET", posts + "/privateId"), line("GET", "/api/collections/" + secret + "/records"),
      line("GET", "/api/realtime"), line("POST", "/api/search/kits/extra"),
      line("OPTIONS", posts), line("DELETE", "/api/collections/owned_models/records"),
    ];
    const result = await apiLatency(Readable.from([data.join("\n")]), [], now);
    expect(result).toMatchObject({
      state: "measured", window: { seconds: 900 }, total: { count: 8 }, ignored: 6,
      groups: {
        "posts.list.read": { count: 1 }, "posts.interactions.write": { count: 2 },
        "cabinet.items.read": { count: 1 }, "cabinet.items.write": { count: 1 },
        "designers.read": { count: 1 }, "kits.search.read": { count: 1 }, "kits.catalog.read": { count: 1 },
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/禁止回显|privateId|Authorization|filter=|\/api\//);
  });

  it("超长行和坏字节跨块时跳过整行，兼容分块中文和末尾无换行", async () => {
    const good = Buffer.from(line("GET", posts, 200, { duration: 0.0123456 }));
    const split = good.indexOf(secret) + 1;
    const chunks = [
      Buffer.alloc(65536, 32), good, Buffer.from("\n"), Buffer.from([255, 10]),
      good.subarray(0, split), good.subarray(split),
    ];
    expect(await apiLatency(Readable.from(chunks), args)).toMatchObject({
      state: "partial", malformed: 2, total: { count: 1, p99Ms: 12.3 },
    });
  });

  it("损坏或空输入不能给出零耗时和零失败率", async () => {
    const bad = [secret, "null", ...[{ duration: -1 }, { duration: "1" }, { ts: null }, { status: 999 },
      { request: {} }].map(extra => line("GET", posts, 200, extra))];
    for (const rows of [[], bad]) {
      const result = await apiLatency(Readable.from([rows.join("\n")]), args);
      expect(result).toMatchObject({ state: "empty", malformed: rows.length, groups: {},
        total: { count: 0, p50Ms: null, p95Ms: null, p99Ms: null, failureRate: null } });
      expect(JSON.stringify(result)).not.toContain(secret);
    }
  });

  it("无效参数拒绝读取，输入流中断时不返回残缺统计或错误详情", async () => {
    for (const invalid of [["--minutes"], ["--minutes", "0"], ["--minutes", "1.5"], ["--minutes", "1441"],
      ["--until", "2026-02-30T00:00:00Z"], ["--until", "2026-12-27"], [...args, ...args], [secret, "1"]]) {
      expect(await apiLatency(null, invalid)).toEqual({ version: 1, state: "invalid_options" });
    }
    expect(await apiLatency({ isTTY: true }, args)).toEqual({ version: 1, state: "input_error" });
    async function* interrupted() { yield line() + "\n"; throw Error(secret); }
    expect(await apiLatency(interrupted(), args)).toEqual({ version: 1, state: "input_error" });
  });
});
