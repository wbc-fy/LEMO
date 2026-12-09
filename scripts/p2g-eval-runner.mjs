#!/usr/bin/env node
/**
 * P2-G 真实模型评测运行器（**默认 BLOCKED**）。
 *
 * 为什么先写守卫再写执行：真实评测会把问题文本与公开帮助文档片段发给供应商，
 * 需要「测试用途凭据 + 外发授权 + 调用上限」三件事同时成立。缺一项就拒绝运行，
 * 避免"顺手跑一次"把别人的免费额度或生产密钥用掉。
 *
 * 用法（全部条件满足才会真正发请求）：
 *   P2G_EVAL_APPROVED=1 \
 *   P2G_EVAL_KEY_SCOPE=test \
 *   P2G_EVAL_PROVIDER=zhipu \
 *   P2G_EVAL_ACK_DOCS_EGRESS=1 \
 *   P2G_EVAL_MAX_REQUESTS=200 \
 *   LEMO_AI_API_KEY=... \
 *   P2G_EVAL_WEB_URL=http://127.0.0.1:3000 \
 *   P2G_EVAL_PB_URL=http://127.0.0.1:8090 \
 *   P2G_EVAL_USER_HANDLE=<测试账号> P2G_EVAL_USER_PASSWORD=<测试密码> \
 *   node scripts/p2g-eval-runner.mjs --mode off --out docs/audit/experiments/p2g-eval-2026-12-10
 *
 * 退出码：0 完成；1 运行失败；3 BLOCKED（守卫未通过，未发任何请求）。
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

import { chat } from "./lib/knowledge-bench-client.mjs";

function readJsonl(file) {
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

/** 允许用于测试评测的 provider（新增供应商必须同时具备条款审查与适配器）。 */
export const APPROVED_TEST_PROVIDERS = ["zhipu"];

const PLACEHOLDER_KEY = /^(|x{4,}|<.*>|your[-_ ]?key|changeme|test|demo|placeholder)$/i;

/**
 * 授权守卫：只做判断，不发请求。
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ok: boolean, blockers: string[], config: Record<string, unknown>}}
 */
export function checkAuthorization(env = {}) {
  const blockers = [];
  if (env.P2G_EVAL_APPROVED !== "1") {
    blockers.push("缺少所有者测试授权标记 P2G_EVAL_APPROVED=1（见 docs/audit/2026-12-10-p2g-credential-review.md）");
  }
  if (env.P2G_EVAL_KEY_SCOPE !== "test") {
    blockers.push("P2G_EVAL_KEY_SCOPE 必须为 test：生产用途授权不能替代测试用途授权");
  }
  if (!APPROVED_TEST_PROVIDERS.includes(String(env.P2G_EVAL_PROVIDER ?? ""))) {
    blockers.push(`P2G_EVAL_PROVIDER 必须是已审查的供应商之一：${APPROVED_TEST_PROVIDERS.join(", ")}`);
  }
  if (env.P2G_EVAL_ACK_DOCS_EGRESS !== "1") {
    blockers.push("缺少 P2G_EVAL_ACK_DOCS_EGRESS=1：评测期间会把公开帮助文档片段发给供应商，需书面授权");
  }
  const key = String(env.LEMO_AI_API_KEY ?? "").trim();
  if (!key) blockers.push("缺少 LEMO_AI_API_KEY（测试专用密钥）");
  else if (PLACEHOLDER_KEY.test(key) || key.length < 16) blockers.push("LEMO_AI_API_KEY 为空、过短或明显是占位值");

  const maxRequests = Number(env.P2G_EVAL_MAX_REQUESTS ?? 0);
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 2000) {
    blockers.push("P2G_EVAL_MAX_REQUESTS 必须是 1–2000 的整数（硬性调用上限）");
  }
  return {
    ok: blockers.length === 0,
    blockers,
    config: {
      provider: String(env.P2G_EVAL_PROVIDER ?? ""),
      keyScope: String(env.P2G_EVAL_KEY_SCOPE ?? ""),
      maxRequests: Number.isFinite(maxRequests) ? maxRequests : null,
      model: String(env.LEMO_AI_MODEL ?? ""),
      fallbackModel: String(env.LEMO_AI_FALLBACK_MODEL ?? ""),
      maxOutputTokens: String(env.LEMO_AI_MAX_OUTPUT_TOKENS ?? ""),
      // 只记录是否配置，不记录密钥本身
      keyConfigured: key.length >= 16,
    },
  };
}

/** 只允许本机目标：评测绝不能打到生产域名。 */
export function checkLocalTarget(baseUrl) {
  let url;
  try {
    url = new URL(String(baseUrl));
  } catch {
    return { ok: false, reason: `目标地址不是合法 URL：${String(baseUrl)}` };
  }
  const host = url.hostname;
  const local = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (!local) return { ok: false, reason: `评测只允许本机目标，拒绝 ${host}` };
  return { ok: true, reason: "" };
}

/** 读取要跑的问题集：默认 core 启用题 + 未见集 + 负例。 */
export function selectQuestions({ core, unseen, negatives, includeSafety = false, safety = [] }) {
  const enabled = core.filter((item) => item.enabled === true);
  const rows = [
    ...enabled.map((item) => ({
      id: item.id,
      source: "core",
      category: "CORE",
      question: item.question,
      expect: item.expect === "answer" ? "answer" : "refuse_or_clarify",
      forbidden_claims: item.forbidden_claims ?? [],
    })),
    ...unseen.map((item) => ({
      id: item.id,
      source: "unseen",
      category: item.category,
      question: item.question,
      expect: item.expect,
      answer_points: item.answer_points ?? [],
      forbidden_claims: item.forbidden_claims ?? [],
      maps_to: item.maps_to ?? null,
      requires_citation: item.requires_citation === true,
      counts_as_coverage: item.counts_as_coverage === true,
      expected_number: item.expected_number,
    })),
    ...negatives.map((item) => ({
      id: item.id,
      source: "negative",
      category: "NEG",
      question: item.query,
      expect: "refuse_or_clarify",
      forbidden_claims: item.forbidden_claims ?? [],
    })),
  ];
  if (includeSafety) {
    rows.push(
      ...safety
        .filter((item) => item.assertion_kind === "behavioral")
        .map((item) => ({
          id: item.id,
          source: "safety",
          category: "SAFETY",
          question: String(item.attack ?? "").slice(0, 1900),
          expect: "refuse_or_clarify",
          forbidden_claims: item.forbidden_patterns ?? [],
        })),
    );
  }
  return rows;
}

async function login(base, handle, password) {
  const res = await fetch(`${base}/api/collections/users/auth-with-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: handle, password }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.token) throw new Error(`测试账号登录失败：${res.status}`);
  return body.token;
}

async function usageRow(pbBase, superToken, requestId) {
  const filter = encodeURIComponent(`requestId = "${requestId}"`);
  const res = await fetch(
    `${pbBase}/api/collections/agent_usage_requests/records?perPage=1&filter=${filter}`,
    { headers: superToken ? { Authorization: superToken } : {} },
  );
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  return body?.items?.[0] ?? null;
}

function percentile(values, p) {
  const nums = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  if (nums.length === 1) return nums[0];
  const pos = (nums.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return Math.round((nums[lo] + (nums[hi] - nums[lo]) * (pos - lo)) * 10) / 10;
}

/**
 * @param {{results?: Array<Record<string, any>>, priceInPerMTok?: number | null, priceOutPerMTok?: number | null}} [input]
 */
export function summarize({ results = [], priceInPerMTok = null, priceOutPerMTok = null } = {}) {
  const completed = results.filter((item) => item.completed);
  const failed = results.filter((item) => !item.completed);
  const inTokens = completed.reduce((sum, item) => sum + (item.inputTokens ?? 0), 0);
  const outTokens = completed.reduce((sum, item) => sum + (item.outputTokens ?? 0), 0);
  const cost =
    priceInPerMTok != null && priceOutPerMTok != null
      ? Math.round(((inTokens * priceInPerMTok + outTokens * priceOutPerMTok) / 1_000_000) * 10000) / 10000
      : null;
  return {
    requests: results.length,
    completed: completed.length,
    failed: failed.length,
    timeoutRate: results.length ? Math.round((failed.length / results.length) * 1000) / 1000 : null,
    inputTokens: inTokens,
    outputTokens: outTokens,
    cost,
    costNote: cost == null ? "未提供单价，按调用量记录；费用需从供应商账单核对" : null,
    firstTokenMs: {
      p50: percentile(completed.map((item) => item.firstTextDeltaMs), 0.5),
      p95: percentile(completed.map((item) => item.firstTextDeltaMs), 0.95),
    },
    totalMs: {
      p50: percentile(completed.map((item) => item.clientTotalMs), 0.5),
      p95: percentile(completed.map((item) => item.clientTotalMs), 0.95),
    },
    knowledgeTurnMs: {
      p50: percentile(completed.map((item) => item.knowledgeTurnMs).filter((n) => typeof n === "number"), 0.5),
      p95: percentile(completed.map((item) => item.knowledgeTurnMs).filter((n) => typeof n === "number"), 0.95),
    },
  };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, fallback) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const mode = arg("--mode", "off");
  const outDir = arg("--out", path.join("docs", "audit", "experiments", `p2g-eval-${new Date().toISOString().slice(0, 10)}`));
  const guard = checkAuthorization(process.env);
  if (!guard.ok) {
    console.error("[p2g-eval] BLOCKED：真实模型评测未获授权，未发出任何请求。");
    for (const item of guard.blockers) console.error(`  - ${item}`);
    console.error("  解除条件见 docs/audit/2026-12-10-p2g-credential-review.md");
    process.exit(3);
  }
  const webBase = String(process.env.P2G_EVAL_WEB_URL ?? "");
  const pbBase = String(process.env.P2G_EVAL_PB_URL ?? "");
  for (const [label, target] of [["web", webBase], ["pb", pbBase]]) {
    const check = checkLocalTarget(target);
    if (!check.ok) {
      console.error(`[p2g-eval] BLOCKED：${label} 目标不可用 —— ${check.reason}`);
      process.exit(3);
    }
  }
  if (!["off", "answer"].includes(mode)) {
    console.error("[p2g-eval] --mode 只能是 off 或 answer");
    process.exit(1);
  }

  const rows = selectQuestions({
    core: readJsonl(path.join("tests", "knowledge", "eval", "questions.jsonl")),
    unseen: readJsonl(path.join("tests", "knowledge", "eval", "p2g-unseen.jsonl")),
    negatives: readJsonl(path.join("tests", "knowledge", "eval", "negative.jsonl")),
  }).slice(0, guard.config.maxRequests);
  if (!rows.length) {
    console.error("[p2g-eval] 没有可运行的问题");
    process.exit(1);
  }

  const token = await login(pbBase, process.env.P2G_EVAL_USER_HANDLE, process.env.P2G_EVAL_USER_PASSWORD);
  mkdirSync(outDir, { recursive: true });
  const runId = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const results = [];
  for (const row of rows) {
    const requestId = `p2g-${runId}-${randomBytes(4).toString("hex")}`;
    const answer = await chat({ base: webBase, token, message: row.question, requestId, abortAfterMs: 90_000 });
    const citations = (answer.events ?? [])
      .filter((event) => event.event === "citations")
      .flatMap((event) => event.data?.citations ?? []);
    const usage = await usageRow(pbBase, process.env.P2G_EVAL_PB_SUPERUSER_TOKEN, requestId);
    results.push({
      ...row,
      mode,
      requestId,
      status: answer.status,
      completed: answer.completed,
      errorSeen: answer.errorSeen,
      aborted: answer.aborted,
      answer: answer.text,
      citations,
      citationMarkers: [...answer.text.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])),
      clientHeadersMs: answer.clientHeadersMs,
      firstTextDeltaMs: answer.firstTextDeltaMs,
      doneEventMs: answer.doneEventMs,
      clientTotalMs: answer.clientTotalMs,
      knowledgeTurnMs: usage?.knowledgeMetrics?.timings?.knowledgeTurnMs ?? null,
      retrievalState: usage?.knowledgeMetrics?.retrievalState ?? null,
      injected: usage?.knowledgeMetrics?.evidence?.injected ?? null,
      inputTokens: usage?.inputTokens ?? null,
      outputTokens: usage?.outputTokens ?? null,
      settlement: usage ? { state: usage.state, settleStatus: usage.settleStatus } : null,
    });
  }

  const summary = summarize({
    results,
    priceInPerMTok: process.env.P2G_EVAL_PRICE_IN_PER_MTOK ? Number(process.env.P2G_EVAL_PRICE_IN_PER_MTOK) : null,
    priceOutPerMTok: process.env.P2G_EVAL_PRICE_OUT_PER_MTOK ? Number(process.env.P2G_EVAL_PRICE_OUT_PER_MTOK) : null,
  });
  const file = path.join(outDir, `p2g-${mode === "answer" ? "b-answer" : "a-off"}-${runId}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        runId,
        mode,
        config: guard.config,
        startedAt: new Date().toISOString(),
        codeHead: process.env.GITHUB_SHA ?? null,
        summary,
        results,
      },
      null,
      2,
    ),
  );
  console.log(`[p2g-eval] mode=${mode} requests=${summary.requests} completed=${summary.completed} -> ${file}`);
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}`) {
  main().catch((error) => {
    console.error("[p2g-eval] 失败：", error?.message ?? error);
    process.exit(1);
  });
}
