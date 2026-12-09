#!/usr/bin/env node
/**
 * P2-F3/F4：读取 knowledge-joint-bench 的原始 JSON，输出可复核的聚合摘要。
 *
 * 口径：
 * - 延迟优先用服务端 metrics（不受 Docker Desktop 宿主端口转发抖动影响）；
 * - 未实际检索的请求不进入检索延迟样本；skipped 不进入知识回合样本；
 * - 首字 missing 单独计数，不当作 0ms；
 * - 同时给出客户端观测值（含宿主端口转发）以便对照。
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "docs/audit/experiments");
const arg = (name) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
const profiles = arg("--profiles")?.split(",") ?? ["2c2g", "4c4g"];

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

function latest(profile) {
  const files = readdirSync(dir)
    .filter((name) => name.startsWith(`p2f-joint-${profile}-`) && name.endsWith(".json"))
    .sort();
  if (files.length === 0) throw new Error(`没有 ${profile} 的原始数据`);
  const file = path.join(dir, files.at(-1));
  return { file, data: JSON.parse(readFileSync(file, "utf8")) };
}

function summarize(profile) {
  const { file, data } = latest(profile);
  const modes = {};
  let sampledPeakMiB = 0;
  for (const [mode, value] of Object.entries(data.modesData)) {
    const metrics = (value.metrics ?? []).map((row) => row.knowledgeMetrics).filter(Boolean);
    const knowledge = metrics.filter((m) => m.retrievalState !== "skipped");
    const retrieved = metrics.filter((m) => m.retrieved);
    const first = metrics.map((m) => Number(m.timings?.firstTokenMs ?? 0));
    const allSamples = (value.samples ?? []).concat(value.concurrency?.samples ?? []);
    const memByContainer = {};
    let maxMem = 0;
    let maxCpu = 0;
    for (const sample of allSamples) {
      maxMem = Math.max(maxMem, sample.memMiB ?? 0);
      maxCpu = Math.max(maxCpu, sample.cpuPerc ?? 0);
      for (const [name, stat] of Object.entries(sample.perContainer ?? {})) {
        const short = name.replace(/^lemo-p2f-[^-]+-[^-]+-/, "");
        memByContainer[short] = Math.max(memByContainer[short] ?? 0, stat.memMiB ?? 0);
      }
    }
    sampledPeakMiB = Math.max(sampledPeakMiB, maxMem);
    const pb = (value.pbLatency ?? []).concat(value.concurrency?.pbLatency ?? []);
    modes[mode] = {
      samples: {
        metrics: metrics.length,
        knowledgeTurn: knowledge.length,
        retrieved: retrieved.length,
        firstToken: first.filter((n) => n > 0).length,
        missingFirstToken: first.filter((n) => n <= 0).length,
      },
      knowledgeTurnMs: {
        p50: percentile(knowledge.map((m) => m.timings.knowledgeTurnMs), 0.5),
        p95: percentile(knowledge.map((m) => m.timings.knowledgeTurnMs), 0.95),
        p99: percentile(knowledge.map((m) => m.timings.knowledgeTurnMs), 0.99),
      },
      retrievalMs: {
        p50: percentile(retrieved.map((m) => m.retrieval.elapsedMs), 0.5),
        p95: percentile(retrieved.map((m) => m.retrieval.elapsedMs), 0.95),
        p99: percentile(retrieved.map((m) => m.retrieval.elapsedMs), 0.99),
      },
      serverTotalMs: {
        p50: percentile(metrics.map((m) => m.timings.totalMs), 0.5),
        p95: percentile(metrics.map((m) => m.timings.totalMs), 0.95),
        p99: percentile(metrics.map((m) => m.timings.totalMs), 0.99),
      },
      firstTokenMs: {
        p50: percentile(first.filter((n) => n > 0), 0.5),
        p95: percentile(first.filter((n) => n > 0), 0.95),
        p99: percentile(first.filter((n) => n > 0), 0.99),
      },
      client: {
        coldMs: value.requests?.[0]?.clientTotalMs ?? value.requests?.[0]?.totalMs ?? null,
        totalP50: percentile((value.requests ?? []).map((r) => r.clientTotalMs ?? r.totalMs), 0.5),
        totalP95: percentile((value.requests ?? []).map((r) => r.clientTotalMs ?? r.totalMs), 0.95),
        headersP95: percentile((value.requests ?? []).map((r) => r.clientHeadersMs).filter((n) => typeof n === "number"), 0.95),
        firstChunkP95: percentile(
          (value.requests ?? []).map((r) => r.clientFirstChunkMs ?? r.firstTokenMs).filter((n) => typeof n === "number"),
          0.95,
        ),
        startP95: percentile((value.requests ?? []).map((r) => r.startEventMs).filter((n) => typeof n === "number"), 0.95),
        firstTextDeltaP95: percentile(
          (value.requests ?? []).map((r) => r.firstTextDeltaMs).filter((n) => typeof n === "number"),
          0.95,
        ),
        doneP95: percentile((value.requests ?? []).map((r) => r.doneEventMs).filter((n) => typeof n === "number"), 0.95),
        legacyTiming: (value.requests ?? []).every((r) => r.clientHeadersMs === undefined),
      },
      completion: value.completion ?? null,
      evidence: {
        injectedValid: metrics.filter((m) => (m.evidence?.injected?.items ?? 0) > 0).length,
        candidatesValid: metrics.filter((m) => (m.evidence?.candidates?.items ?? 0) > 0).length,
      },
      memoryMiB: { maxGroup: maxMem, perContainer: memByContainer },
      cpuPercentMax: maxCpu,
      pbLatencyMs: {
        samples: pb.length,
        p50: percentile(pb, 0.5),
        p95: percentile(pb, 0.95),
        p99: percentile(pb, 0.99),
      },
      knowledgeRequests: value.knowledgeRequests ?? null,
      concurrency: value.concurrency
        ? { statuses: value.concurrency.statuses, pbLatency: value.concurrency.pbLatency?.length ?? 0 }
        : null,
    };
  }
  return {
    profile,
    budget: data.budget,
    quotaSum: {
      cpus: Object.values(data.budget?.services ?? {}).reduce((sum, item) => sum + Number(item.cpus ?? 0), 0),
      memMiB: Object.values(data.budget?.services ?? {}).reduce((sum, item) => sum + Number(item.mem ?? 0), 0),
    },
    cgroupPeakMiB: Object.fromEntries(
      Object.entries(data.resource?.cgroups ?? {}).map(([name, stat]) => [
        name.replace(/^lemo-p2f-[^-]+-[^-]+-/, ""),
        Math.round(((stat?.memoryPeakBytes ?? 0) / 1048576) * 10) / 10,
      ]),
    ),
    cgroupPeakSumMiB:
      Math.round(
        (Object.values(data.resource?.cgroups ?? {}).reduce((sum, stat) => sum + (stat?.memoryPeakBytes ?? 0), 0) /
          1048576) *
          10,
      ) / 10,
    sampledPeakMiB: Math.round(sampledPeakMiB * 10) / 10,
    source: path.relative(root, file),
    createdAt: data.createdAt,
    codeHead: data.codeHead ?? null,
    images: data.images ?? null,
    runParams: data.runParams ?? null,
    containerLifecycle: data.containerLifecycle ?? null,
    knowledgeColdStartMs: data.knowledge?.coldStartMs ?? null,
    counts: {
      docs: data.knowledge?.health?.docs ?? null,
      chunks: data.knowledge?.health?.chunks ?? null,
      vectors: data.knowledge?.health?.vectors ?? null,
    },
    resource: {
      oomOrRestart: data.resource?.oomOrRestart ?? [],
      containers: data.resource?.containers ?? {},
      cgroups: data.resource?.cgroups ?? {},
      final: data.resource?.final ?? null,
    },
    modes,
    faults: data.faults,
    faultMaxTotalMs: (() => {
      let max = 0;
      const walk = (value) => {
        if (!value || typeof value !== "object") return;
        if (typeof value.totalMs === "number") max = Math.max(max, value.totalMs);
        for (const child of Object.values(value)) walk(child);
      };
      walk(data.faults ?? {});
      return Math.round(max * 10) / 10;
    })(),
  };
}

function summarizeSoak(profile) {
  const dir = path.join(root, "docs/audit/experiments/p2f-soak");
  const files = readdirSync(dir)
    .filter((name) => name.startsWith(`p2f-joint-${profile}-`) && name.endsWith(".json"))
    .sort();
  if (files.length === 0) return null;
  const file = path.join(dir, files.at(-1));
  const data = JSON.parse(readFileSync(file, "utf8"));
  const value = data.modesData.answer;
  const metrics = (value.metrics ?? []).map((row) => row.knowledgeMetrics).filter(Boolean);
  const knowledge = metrics.filter((m) => m.retrievalState !== "skipped");
  const memory = (value.samples ?? []).map((sample) => sample.memMiB ?? 0);
  return {
    profile,
    source: path.relative(root, file),
    requests: metrics.length,
    knowledgeTurnMs: {
      p50: percentile(knowledge.map((m) => m.timings.knowledgeTurnMs), 0.5),
      p95: percentile(knowledge.map((m) => m.timings.knowledgeTurnMs), 0.95),
      p99: percentile(knowledge.map((m) => m.timings.knowledgeTurnMs), 0.99),
      max: knowledge.length ? Math.max(...knowledge.map((m) => m.timings.knowledgeTurnMs)) : null,
    },
    memoryMiB: {
      first: memory[0] ?? null,
      last: memory.at(-1) ?? null,
      max: memory.length ? Math.max(...memory) : null,
    },
    oomOrRestart: data.resource?.oomOrRestart ?? [],
    samples: memory.length,
  };
}

const out = profiles.map(summarize);
const soak = profiles.map(summarizeSoak).filter(Boolean);
if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ joint: out, soak }, null, 2));
} else {
  for (const item of out) {
    console.log(`\n## ${item.profile} (${item.source})`);
    console.log(`cold=${item.knowledgeColdStartMs}ms docs=${item.counts.docs} chunks=${item.counts.chunks} vectors=${item.counts.vectors}`);
    for (const [mode, value] of Object.entries(item.modes)) {
      console.log(
        `${mode}: n=${value.samples.metrics} turn p50/p95/p99=${value.knowledgeTurnMs.p50}/${value.knowledgeTurnMs.p95}/${value.knowledgeTurnMs.p99}ms ` +
          `retrieval p95=${value.retrievalMs.p95}ms total p95=${value.serverTotalMs.p95}ms ` +
          `first p95=${value.firstTokenMs.p95}ms(noFirst=${value.samples.missingFirstToken}) ` +
          `mem=${value.memoryMiB.maxGroup}MiB pb p95=${value.pbLatencyMs.p95}ms`,
      );
    }
    console.log(`oom/restart=${JSON.stringify(item.resource.oomOrRestart)}`);
    console.log(`faults=${JSON.stringify(item.faults).slice(0, 600)}`);
  }
}
