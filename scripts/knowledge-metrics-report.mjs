#!/usr/bin/env node
/**
 * P2-F1 / R1：知识检索指标聚合报告（可审计，不存用户内容）。
 *
 * 从 agent_usage_requests 读取每请求的 knowledgeMetrics JSON（服务端账本，规则全 null），
 * 按 mode 聚合请求/跳过/检索/健康缓存/错误分类/候选与注入证据/耗时 p50-p95-p99/并发峰值。
 *
 * 用法（临时或生产只读，超管凭据只从环境读取，不接受命令行明文）：
 *   LEMO_PB_URL=http://127.0.0.1:8090 \
 *   LEMO_PB_ADMIN_EMAIL=... LEMO_PB_ADMIN_PASSWORD=... \
 *   node scripts/knowledge-metrics-report.mjs --days 1 --json
 *
 * 边界：不保存/输出原始问题、token、完整对话、页面内容或知识摘录正文。
 */
import { pathToFileURL } from "node:url";

/** 最近 n 天的北京时间日期（YYYY-MM-DD）；与账本 date 同口径。 */
export function dateWindow(days, now = Date.now()) {
  const out = [];
  const day = 86_400_000;
  for (let i = 0; i < Math.max(1, days); i += 1) {
    out.push(new Date(now + 8 * 3600_000 - i * day).toISOString().slice(0, 10));
  }
  return out;
}

/** 线性插值百分位（输入不必有序；空数组返回 null）。 */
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

function emptyGroup(mode) {
  return {
    mode,
    requests: 0,
    retrievalStates: { skipped: 0, not_started: 0, started: 0 },
    skipped: 0,
    skipReasons: {},
    retrieved: 0,
    health: { cached: 0, networkCallsSum: 0 },
    outcomes: {},
    errors: {},
    evidence: {
      candidates: { valid: 0, empty: 0, chars: 0, tokens: 0 },
      injected: { valid: 0, empty: 0, chars: 0, tokens: 0 },
    },
    samples: { retrievalMs: 0, knowledgeTurnMs: 0, firstTokenMs: 0, noFirstToken: 0, totalMs: 0 },
    retrievalMs: [],
    knowledgeTurnMs: [],
    firstTokenMs: [],
    totalMs: [],
    concurrency: { maxActive: 0, maxActiveSince: "", activeAtEndSum: 0, limit: 0 },
  };
}

/**
 * rows: [{ knowledgeMetrics?: object|string }]
 * meta: { truncated?: boolean, fetchedPages?: number }
 * 返回 { groups, meta }；meta 包含行数/缺失/非法/截断，样本不足不会伪装成 0ms。
 */
export function summarizeKnowledgeMetrics(rows, meta = {}) {
  const groups = new Map();
  let withMetrics = 0;
  let missingMetrics = 0;
  let invalidMetrics = 0;

  for (const row of rows) {
    const rawValue = row.knowledgeMetrics;
    if (rawValue === null || rawValue === undefined || rawValue === "") {
      missingMetrics += 1;
      continue;
    }
    const metrics = parseMetrics(rawValue);
    if (!metrics || typeof metrics !== "object") {
      invalidMetrics += 1;
      continue;
    }
    withMetrics += 1;
    const mode = ["off", "shadow", "answer"].includes(metrics.mode) ? metrics.mode : "unknown";
    const group = groups.get(mode) ?? emptyGroup(mode);
    group.requests += 1;

    const state = ["skipped", "not_started", "started"].includes(metrics.retrievalState)
      ? metrics.retrievalState
      : "unknown";
    group.retrievalStates[state] = (group.retrievalStates[state] ?? 0) + 1;
    if (metrics.skipped) {
      group.skipped += 1;
      const reason = String(metrics.skipReason ?? "unknown");
      group.skipReasons[reason] = (group.skipReasons[reason] ?? 0) + 1;
    }
    if (metrics.retrieved) group.retrieved += 1;
    if (metrics.health?.cached) group.health.cached += 1;
    group.health.networkCallsSum += Number(metrics.health?.networkCalls ?? 0) || 0;

    const outcome = String(metrics.retrieval?.outcome ?? "unknown");
    group.outcomes[outcome] = (group.outcomes[outcome] ?? 0) + 1;
    const reason = metrics.retrieval?.reason;
    if (reason) group.errors[String(reason)] = (group.errors[String(reason)] ?? 0) + 1;

    for (const scope of ["candidates", "injected"]) {
      const items = Number(metrics.evidence?.[scope]?.items ?? 0) || 0;
      if (items > 0) group.evidence[scope].valid += 1;
      else group.evidence[scope].empty += 1;
      group.evidence[scope].chars += Number(metrics.evidence?.[scope]?.chars ?? 0) || 0;
      group.evidence[scope].tokens += Number(metrics.evidence?.[scope]?.tokens ?? 0) || 0;
    }

    /* 未实际检索的 0 不进入检索延迟样本；未产生首字的请求单独计数，不当作 0ms 成功。 */
    if (metrics.retrieved) {
      group.samples.retrievalMs += 1;
      group.retrievalMs.push(Number(metrics.retrieval?.elapsedMs ?? 0) || 0);
    }
    if (state !== "skipped") {
      group.samples.knowledgeTurnMs += 1;
      group.knowledgeTurnMs.push(Number(metrics.timings?.knowledgeTurnMs ?? 0) || 0);
    }
    const firstTokenMs = Number(metrics.timings?.firstTokenMs ?? 0) || 0;
    if (firstTokenMs > 0) {
      group.samples.firstTokenMs += 1;
      group.firstTokenMs.push(firstTokenMs);
    } else {
      group.samples.noFirstToken += 1;
    }
    const totalMs = Number(metrics.timings?.totalMs ?? 0) || 0;
    if (totalMs > 0) {
      group.samples.totalMs += 1;
      group.totalMs.push(totalMs);
    }

    const conc = metrics.concurrency ?? {};
    const maxActive = Number(conc.maxActive ?? 0) || 0;
    if (maxActive >= group.concurrency.maxActive) {
      group.concurrency.maxActive = maxActive;
      if (conc.maxActiveSince) group.concurrency.maxActiveSince = String(conc.maxActiveSince);
    }
    group.concurrency.activeAtEndSum += Number(conc.activeAtEnd ?? 0) || 0;
    group.concurrency.limit = Math.max(group.concurrency.limit, Number(conc.limit ?? 0) || 0);
    groups.set(mode, group);
  }

  const summary = [...groups.values()]
    .map((group) => ({
      ...group,
      retrievalMs: {
        samples: group.samples.retrievalMs,
        p50: percentile(group.retrievalMs, 0.5),
        p95: percentile(group.retrievalMs, 0.95),
        p99: percentile(group.retrievalMs, 0.99),
      },
      knowledgeTurnMs: {
        samples: group.samples.knowledgeTurnMs,
        p50: percentile(group.knowledgeTurnMs, 0.5),
        p95: percentile(group.knowledgeTurnMs, 0.95),
        p99: percentile(group.knowledgeTurnMs, 0.99),
      },
      firstTokenMs: {
        samples: group.samples.firstTokenMs,
        noFirstToken: group.samples.noFirstToken,
        p50: percentile(group.firstTokenMs, 0.5),
        p95: percentile(group.firstTokenMs, 0.95),
        p99: percentile(group.firstTokenMs, 0.99),
      },
      totalMs: {
        samples: group.samples.totalMs,
        p50: percentile(group.totalMs, 0.5),
        p95: percentile(group.totalMs, 0.95),
        p99: percentile(group.totalMs, 0.99),
      },
      concurrency: {
        ...group.concurrency,
        avgActiveAtEnd: group.requests ? Math.round((group.concurrency.activeAtEndSum / group.requests) * 10) / 10 : 0,
        scope: "process_since_start",
      },
    }))
    .sort((a, b) => a.mode.localeCompare(b.mode));

  return {
    groups: summary,
    meta: {
      rows: rows.length,
      withMetrics,
      missingMetrics,
      invalidMetrics,
      truncated: meta.truncated === true,
    },
  };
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
  let truncated = false;
  let totalItems = 0;
  for (let page = 1; page <= 20; page += 1) {
    const url = `${baseUrl}/api/collections/agent_usage_requests/records?perPage=500&page=${page}&filter=${encodeURIComponent(filter)}`;
    const res = await fetch(url, { headers: { Authorization: authBody.token } });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw new Error(`读取账本失败：HTTP ${res.status}`);
    totalItems = Number(body.totalItems ?? 0);
    rows.push(...(body.items ?? []));
    if (rows.length >= totalItems || (body.items ?? []).length === 0) break;
  }
  if (rows.length < totalItems) truncated = true;
  return { rows, truncated };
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
  const { rows, truncated } = await fetchRows({ baseUrl, email, password, days: Number.isFinite(days) ? days : 1 });
  const result = summarizeKnowledgeMetrics(rows, { truncated });
  if (json) console.log(JSON.stringify({ days, ...result }, null, 2));
  else {
    console.log(`知识检索指标（最近 ${days} 天，${result.meta.rows} 行；缺失 ${result.meta.missingMetrics}，非法 ${result.meta.invalidMetrics}，截断=${result.meta.truncated}）`);
    for (const item of result.groups) {
      console.log(
        `${item.mode}: req=${item.requests} states=${JSON.stringify(item.retrievalStates)} retrieved=${item.retrieved} ` +
          `healthCache=${item.health.cached}/net=${item.health.networkCallsSum} ` +
          `retrieval p95=${item.retrievalMs.p95}ms(n=${item.retrievalMs.samples}) ` +
          `turn p95=${item.knowledgeTurnMs.p95}ms(n=${item.knowledgeTurnMs.samples}) ` +
          `first p95=${item.firstTokenMs.p95}ms(noFirst=${item.firstTokenMs.noFirstToken}) ` +
          `injected=${item.evidence.injected.valid}/${item.evidence.injected.valid + item.evidence.injected.empty} ` +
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
