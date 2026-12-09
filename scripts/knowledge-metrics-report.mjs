#!/usr/bin/env node
/**
 * P2-F1：知识检索指标聚合报告（可审计，不存用户内容）。
 *
 * 从 agent_usage_requests 读取每请求的 knowledgeMetrics JSON（服务端账本，规则全 null），
 * 按 mode 聚合：请求/跳过/检索/健康缓存/错误分类/证据计数/耗时 p50/p95/p99/并发槽峰值。
 *
 * 用法（临时或生产只读，超管凭据只从环境读取，不接受命令行明文）：
 *   LEMO_PB_URL=http://127.0.0.1:8090 \
 *   LEMO_PB_ADMIN_EMAIL=... LEMO_PB_ADMIN_PASSWORD=... \
 *   node scripts/knowledge-metrics-report.mjs --days 1 --json
 *
 * 边界：不保存/输出原始问题、token、完整对话、页面内容或知识摘录正文。
 */
import { pathToFileURL } from "node:url";

/** 最近 n 天的北京日期（YYYY-MM-DD）；与账本 date 同口径。 */
export function dateWindow(days, now = Date.now()) {
  const out = [];
  const day = 86_400_000;
  for (let i = 0; i < Math.max(1, days); i += 1) {
    out.push(new Date(now + 8 * 3600_000 - i * day).toISOString().slice(0, 10));
  }
  return out;
}

/** 线性插值百分位（输入不必有序）。 */
export function percentile(values, p) {
  const nums = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  if (nums.length === 1) return nums[0];
  const pos = (nums.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return nums[lo];
  return Math.round((nums[lo] + (nums[hi] - nums[lo]) * (pos - lo)) * 10) / 10;
}

function parseMetrics(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
}

/**
 * rows: [{ knowledgeMetrics?: object|string }]
 * 返回按 mode 聚合的审计结果（不包含任何用户内容）。
 */
export function summarizeKnowledgeMetrics(rows) {
  const groups = new Map();
  for (const row of rows) {
    const metrics = parseMetrics(row.knowledgeMetrics);
    if (!metrics) continue;
    const mode = ["off", "shadow", "answer"].includes(metrics.mode) ? metrics.mode : "unknown";
    const group = groups.get(mode) ?? {
      mode,
      requests: 0,
      skipped: 0,
      skipReasons: {},
      retrieved: 0,
      health: { cached: 0, networkCalls: 0 },
      outcomes: {},
      errors: {},
      evidence: { empty: 0, valid: 0, chars: 0, tokens: 0 },
      retrievalMs: [],
      totalMs: [],
      firstTokenMs: [],
      concurrency: { maxActive: 0, activeAtEndSum: 0, limit: 0 },
    };
    group.requests += 1;
    if (metrics.skipped) {
      group.skipped += 1;
      const reason = String(metrics.skipReason ?? "unknown");
      group.skipReasons[reason] = (group.skipReasons[reason] ?? 0) + 1;
    }
    if (metrics.retrieved) group.retrieved += 1;
    if (metrics.health?.cached) group.health.cached += 1;
    group.health.networkCalls += Number(metrics.health?.networkCalls ?? 0) || 0;
    const outcome = String(metrics.retrieval?.outcome ?? "unknown");
    group.outcomes[outcome] = (group.outcomes[outcome] ?? 0) + 1;
    const reason = metrics.retrieval?.reason;
    if (reason) group.errors[String(reason)] = (group.errors[String(reason)] ?? 0) + 1;
    const items = Number(metrics.evidence?.items ?? 0) || 0;
    if (items > 0) group.evidence.valid += 1;
    else group.evidence.empty += 1;
    group.evidence.chars += Number(metrics.evidence?.chars ?? 0) || 0;
    group.evidence.tokens += Number(metrics.evidence?.tokens ?? 0) || 0;
    group.retrievalMs.push(Number(metrics.retrieval?.elapsedMs ?? 0) || 0);
    group.totalMs.push(Number(metrics.timings?.totalMs ?? 0) || 0);
    group.firstTokenMs.push(Number(metrics.timings?.firstTokenMs ?? 0) || 0);
    group.concurrency.maxActive = Math.max(group.concurrency.maxActive, Number(metrics.concurrency?.maxActive ?? 0) || 0);
    group.concurrency.activeAtEndSum += Number(metrics.concurrency?.activeAtEnd ?? 0) || 0;
    group.concurrency.limit = Math.max(group.concurrency.limit, Number(metrics.concurrency?.limit ?? 0) || 0);
    groups.set(mode, group);
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      retrievalMs: {
        p50: percentile(group.retrievalMs, 0.5),
        p95: percentile(group.retrievalMs, 0.95),
        p99: percentile(group.retrievalMs, 0.99),
      },
      totalMs: {
        p50: percentile(group.totalMs, 0.5),
        p95: percentile(group.totalMs, 0.95),
        p99: percentile(group.totalMs, 0.99),
      },
      firstTokenMs: {
        p50: percentile(group.firstTokenMs, 0.5),
        p95: percentile(group.firstTokenMs, 0.95),
        p99: percentile(group.firstTokenMs, 0.99),
      },
      concurrency: {
        ...group.concurrency,
        avgActiveAtEnd: group.requests ? Math.round((group.concurrency.activeAtEndSum / group.requests) * 10) / 10 : 0,
      },
    }))
    .sort((a, b) => a.mode.localeCompare(b.mode));
}

async function fetchRows({ baseUrl, email, password, days }) {
  const auth = await fetch(`${baseUrl}/api/collections/_superusers/auth-with-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: email, password }),
  });
  const authBody = await auth.json().catch(() => null);
  if (!auth.ok || !authBody?.token) throw new Error(`超管登录失败：HTTP ${auth.status}`);
  const dates = dateWindow(days);
  const filter = dates.map((date) => `date = "${date}"`).join(" || ");
  const rows = [];
  for (let page = 1; page <= 20; page += 1) {
    const url = `${baseUrl}/api/collections/agent_usage_requests/records?perPage=500&page=${page}&filter=${encodeURIComponent(filter)}`;
    const res = await fetch(url, { headers: { Authorization: authBody.token } });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw new Error(`读取账本失败：HTTP ${res.status}`);
    rows.push(...(body.items ?? []));
    if (rows.length >= (body.totalItems ?? 0) || (body.items ?? []).length === 0) break;
  }
  return rows;
}

async function main() {
  const json = process.argv.includes("--json");
  const daysArg = process.argv.indexOf("--days");
  const days = daysArg >= 0 ? Number(process.argv[daysArg + 1]) : 1;
  const baseUrl = (process.env.LEMO_PB_URL ?? "http://127.0.0.1:8090").replace(/\/$/, "");
  const email = process.env.LEMO_PB_ADMIN_EMAIL ?? "";
  const password = process.env.LEMO_PB_ADMIN_PASSWORD ?? "";
  if (!email || !password) {
    console.error("需要 LEMO_PB_ADMIN_EMAIL / LEMO_PB_ADMIN_PASSWORD（只读审计，不使用生产密钥做测试）");
    process.exit(2);
  }
  const rows = await fetchRows({ baseUrl, email, password, days: Number.isFinite(days) ? days : 1 });
  const summary = summarizeKnowledgeMetrics(rows);
  if (json) console.log(JSON.stringify({ days, rows: rows.length, summary }, null, 2));
  else {
    console.log(`知识检索指标（最近 ${days} 天，${rows.length} 行）`);
    for (const item of summary) {
      console.log(
        `${item.mode}: req=${item.requests} skipped=${item.skipped} retrieved=${item.retrieved} ` +
          `healthCache=${item.health.cached} retrieval p50/p95/p99=` +
          `${item.retrievalMs.p50}/${item.retrievalMs.p95}/${item.retrievalMs.p99}ms ` +
          `total p95=${item.totalMs.p95}ms evidence=${item.evidence.valid}/${item.evidence.valid + item.evidence.empty} ` +
          `maxActive=${item.concurrency.maxActive}/${item.concurrency.limit}`,
      );
      console.log(`  outcomes=${JSON.stringify(item.outcomes)} errors=${JSON.stringify(item.errors)}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(String(error?.message ?? error));
    process.exit(1);
  });
}
