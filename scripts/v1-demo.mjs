#!/usr/bin/env node
/**
 * V1.0 RC2 离线演示（不调用生成模型）：
 *   1) 正式知识检索：POST /v1/retrieve，展示命中、来源与索引身份；
 *   2) 改件适配：POST /api/lemo/part-fits/query，展示四态与证据。
 *
 * 用法：
 *   node scripts/v1-demo.mjs --knowledge-url http://127.0.0.1:18091 \
 *     --pb-url http://127.0.0.1:18090 --kit-id <15位> [--part-id <15位>]
 *
 * 只读、零写入；需要已启动的隔离知识服务/PB。缺参数则跳过对应演示。
 */
import { createHash } from "node:crypto";

const args = process.argv.slice(2);
const arg = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const knowledgeUrl = arg("--knowledge-url");
const pbUrl = arg("--pb-url");
const kitId = arg("--kit-id");
const partId = arg("--part-id");

const QUERIES = [
  { q: "发布笔记最多能配几张图片？", keywords: "发布笔记 单帖最多 9 张图片 单张不超过 5MB", expect: "docs/help/publish-note.md" },
  { q: "小乐的每日额度和全站额度是多少？", keywords: "每日额度 每人每天 20 次 全站每天 100 次 北京时间零点", expect: "docs/help/agent-limits.md" },
  { q: "回答到一半卡住了怎么办？", keywords: "超时 60 秒 停止 可以重试", expect: "docs/help/agent-limits.md" },
  { q: "拉黑对方后还能私信吗？", keywords: "拉黑 双方私信断开 黑名单 仅本人可见", expect: "docs/help/messages.md" },
];

const sha = (text) => createHash("sha256").update(text, "utf8").digest("hex");

async function runKnowledge() {
  if (!knowledgeUrl) {
    console.log("[knowledge] 跳过：未给 --knowledge-url");
    return true;
  }
  let ok = true;
  const health = await fetch(`${knowledgeUrl.replace(/\/+$/, "")}/healthz`).then((r) => r.json());
  console.log(`[knowledge] index=${health.index_version} docs=${health.docs} chunks=${health.chunks} vectors=${health.vectors}`);
  for (const item of QUERIES) {
    const response = await fetch(`${knowledgeUrl.replace(/\/+$/, "")}/v1/retrieve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: `${item.q} ${item.keywords}`, domain: "help", top_k: 5, request_id: `demo-${Date.now()}` }),
    });
    if (!response.ok) {
      console.log(`[knowledge] FAIL ${response.status} ${item.q}`);
      ok = false;
      continue;
    }
    const data = await response.json();
    const hits = Array.isArray(data.hits) ? data.hits : [];
    const hit = hits.find((row) => row.source_id === item.expect);
    console.log(`\n[knowledge] ${item.q}`);
    console.log(`  status=${data.status} evidence=${data.evidence_status} hits=${hits.length} expected=${hit ? "HIT" : "MISS"}`);
    for (const row of hits.slice(0, 3)) {
      console.log(`  - ${row.source_id} §${row.section}: ${String(row.excerpt).slice(0, 70)}`);
    }
    if (!hit) ok = false;
  }
  return ok;
}

async function runPartFits() {
  if (!pbUrl || (!kitId && !partId)) {
    console.log("[partfit] 跳过：需要 --pb-url 与 --kit-id 或 --part-id");
    return true;
  }
  const body = partId ? { partId } : { kitId };
  const response = await fetch(`${pbUrl.replace(/\/+$/, "")}/api/lemo/part-fits/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    console.log(`[partfit] FAIL ${response.status}`);
    return false;
  }
  const data = await response.json();
  const items = Array.isArray(data.items) ? data.items : [];
  console.log(`\n[partfit] ${partId ? `partId=${partId}` : `kitId=${kitId}`} items=${items.length}`);
  const counts = { confirmed: 0, conditional: 0, unverified: 0, incompatible: 0 };
  for (const row of items) {
    counts[row.status] = (counts[row.status] ?? 0) + 1;
    console.log(`  - ${row.title} / ${row.name}: ${row.status}${row.conditions ? `（${row.conditions}）` : ""}`);
  }
  console.log(`  四态: ${JSON.stringify(counts)}  payload_sha256=${sha(JSON.stringify(items)).slice(0, 16)}`);
  if (counts.confirmed + counts.conditional + counts.unverified + counts.incompatible !== items.length) {
    console.log("[partfit] FAIL：出现四态之外的 status");
    return false;
  }
  console.log("  confirmed 只来自服务端派生；unverified 不得当兼容。");
  return true;
}

const results = await Promise.all([runKnowledge(), runPartFits()]);
if (!results.every(Boolean)) process.exitCode = 1;
