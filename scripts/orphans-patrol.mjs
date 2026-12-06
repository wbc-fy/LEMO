/**
 * 孤儿产物 **只读巡检**（P2 最后一批 · 最终整改）。
 *
 * 本阶段明确**只交付 dry-run**：
 *   - 没有任何删除分支、没有 `--apply`、没有 env 解锁开关；
 *   - 输出可复现清单（可删 / 保留原因），人工复核后再决定后续方案。
 *
 * 用法（可重复执行；建议每天一次，只读）：
 *   rclone lsjson oss:<bucket>/mod-parts --recursive > /tmp/objects.json
 *   PB_BASE=http://127.0.0.1:8090 PB_TOKEN=… \
 *     node scripts/orphans-patrol.mjs --list /tmp/objects.json --bucket <bucket> [--prefix mod-parts/] [--json]
 *
 * 退出码：0 = 巡检完成（无论是否发现候选）；2 = 参数/清单/快照不可信（拒绝巡检）。
 */
import fs from "node:fs";
import { planOrphanSweep, summarizeKept, ORPHAN_RETENTION_DAYS } from "../worker/orphans.mjs";
import { normalizeListing } from "./lib/orphan-listing.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback = "") => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const flag = (name) => args.includes("--" + name);

const listFile = opt("list");
const bucket = opt("bucket");
const prefix = opt("prefix", "mod-parts/");
const retentionDays = Number(opt("retention-days", String(ORPHAN_RETENTION_DAYS)));
const asJson = flag("json");
const base = (process.env.PB_BASE || process.env.LEMO_PB_SERVER_URL || "").replace(/\/+$/, "");
const token = process.env.PB_TOKEN || "";

if (flag("apply") || flag("delete") || flag("yes")) {
  console.error("本阶段只交付 dry-run 巡检：拒绝任何删除参数（--apply/--delete/--yes）。");
  process.exit(2);
}
if (!listFile || !fs.existsSync(listFile)) {
  console.error("用法：PB_BASE=… PB_TOKEN=… node scripts/orphans-patrol.mjs --list <lsjson> --bucket <bucket> [--prefix mod-parts/] [--json]");
  process.exit(2);
}
if (!bucket) {
  console.error("必须显式 --bucket：拿错桶的清单会得出错误结论。");
  process.exit(2);
}
if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
  console.error(`非法 --retention-days：${opt("retention-days")}`);
  process.exit(2);
}
if (!base || !token) {
  console.error("缺少 PB_BASE / PB_TOKEN：无法取得完整引用快照。");
  process.exit(2);
}

const normalized = normalizeListing(JSON.parse(fs.readFileSync(listFile, "utf8")), { bucket, prefix });
if (!normalized.ok) {
  console.error("清单不可信，拒绝巡检：");
  for (const r of normalized.rejected.slice(0, 10)) console.error(`  - ${r.reason} ${JSON.stringify(r.raw)}`);
  process.exit(2);
}

async function listAll(collection, fields) {
  const out = [];
  let page = 1;
  let total = 0;
  for (;;) {
    const url = `${base}/api/collections/${collection}/records?perPage=200&page=${page}&fields=${encodeURIComponent(fields)}`;
    const res = await fetch(url, { headers: { Authorization: token } });
    if (!res.ok) throw new Error(`读取 ${collection} 失败 status=${res.status}`);
    const body = await res.json();
    total = Number(body.totalItems || 0);
    out.push(...(body.items || []));
    if (page >= (body.totalPages || 1)) break;
    page += 1;
  }
  return { rows: out, total };
}

const jobs = await listAll("upload_jobs", "id,status,leaseToken,leaseUntil,outputKey");
const parts = await listAll("mod_parts", "id,processedKey");

if (jobs.rows.length !== jobs.total || parts.rows.length !== parts.total) {
  console.error(`快照分页不完整：jobs ${jobs.rows.length}/${jobs.total}，parts ${parts.rows.length}/${parts.total}`);
  process.exit(2);
}

const now = Date.now();
const references = {
  complete: true,
  outputKeys: jobs.rows.map((j) => String(j.outputKey || "")).filter(Boolean),
  processedKeys: parts.rows.map((p) => String(p.processedKey || "")).filter(Boolean),
  inflightTokens: jobs.rows
    .filter((j) => {
      if (j.status !== "running" && j.status !== "pending") return false;
      const until = String(j.leaseUntil || "");
      const ms = until ? Date.parse(until.replace(" ", "T")) : NaN;
      return !Number.isFinite(ms) || ms > now;
    })
    .map((j) => String(j.leaseToken || ""))
    .filter(Boolean),
  totalItems: { jobs: jobs.total, parts: parts.total },
};

const plan = planOrphanSweep({ entries: normalized.entries, references, retentionMs: retentionDays * 86400000 });
const result = {
  mode: "dry-run",
  bucket,
  prefix,
  retentionDays,
  scanned: plan.scanned,
  candidateCount: plan.deletable.length,
  kept: summarizeKept(plan.kept),
  snapshot: references.totalItems,
};

if (asJson) {
  /* 机器可读：直接给巡检/告警系统消费 */
  console.log(JSON.stringify({ ...result, candidates: plan.deletable }, null, 2));
} else {
  console.log(`\n孤儿产物只读巡检（dry-run） bucket=${bucket} prefix=${prefix} 保留期=${retentionDays} 天`);
  console.log(`对象 ${plan.scanned} · 候选 ${plan.deletable.length} · 保留 ${plan.kept.length} ${JSON.stringify(result.kept)}`);
  console.log(`快照：jobs=${references.totalItems.jobs} parts=${references.totalItems.parts}`);
  for (const key of plan.deletable.slice(0, 10)) console.log("  候选 " + key);
  if (plan.deletable.length > 10) console.log(`  …另有 ${plan.deletable.length - 10} 条`);
  for (const item of plan.kept.slice(0, 10)) console.log(`  保留(${item.reason}) ${item.key}`);
  console.log("\n本阶段只交付 dry-run：不提供任何删除入口。");
}
