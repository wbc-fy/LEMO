/**
 * ============================================================
 * 数据库迁移演练（P2 最后一批 · 迁移）
 * ============================================================
 * 两段式验证，全部在**临时目录**里跑，不碰任何真实数据：
 *
 *   ① 全新库初始化：空目录 + 全量迁移 → 断言关键集合/字段/索引存在；
 *   ② 存量库升级：先只应用到「倒数第 3 条之前」的迁移集合，写入一行可识别数据，
 *      再用全量迁移继续升级同一份数据 → 断言旧行还在、新字段已就位。
 *
 * 失败时打印 PocketBase 输出尾部与未通过断言，便于定位是哪一条迁移。
 *
 * 用法：
 *   PB_BINARY=./backend/pocketbase.exe node scripts/migration-drill.mjs
 *   node scripts/migration-drill.mjs --keep    # 保留临时目录便于排查
 */
import { spawnTestPocketBase } from "./lib/test-pocketbase.mjs";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pbBin = process.env.PB_BINARY || path.join(root, "backend", process.platform === "win32" ? "pocketbase.exe" : "pocketbase");
const keep = process.argv.includes("--keep");
const migrationsDir = path.join(root, "backend", "pb_migrations");
const SUPER_EMAIL = "drill@lemo.invalid";
const SUPER_PASS = "drill-pass-123456";

if (!fs.existsSync(pbBin)) {
  console.error(`MIGRATION DRILL FAIL：找不到 PocketBase 可执行文件 ${pbBin}（用 PB_BINARY 指定）`);
  process.exit(1);
}
const allMigrations = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".js")).sort();
if (!allMigrations.length) {
  console.error("MIGRATION DRILL FAIL：迁移目录为空");
  process.exit(1);
}

/* 显式 #91 基线：只保留编号 <= 1798300000 的迁移（#91 合入的那条），
   精确覆盖"已经跑过 #91 原始迁移的库"的升级路径 */
const BASELINE_MIGRATION = "1798300000";
const oldMigrations = allMigrations.filter((f) => f.slice(0, 10) <= BASELINE_MIGRATION);
if (!oldMigrations.some((f) => f.startsWith(BASELINE_MIGRATION))) {
  console.error("MIGRATION DRILL FAIL：#91 基线迁移 1798300000 不在迁移集合里");
  process.exit(1);
}
if (oldMigrations.some((f) => f.startsWith("17984"))) {
  console.error("MIGRATION DRILL FAIL：基线集合不得包含向前修复迁移 1798400000");
  process.exit(1);
}
const failures = [];
const log = (msg) => console.log(msg);

function runPb(args, label) {
  const r = spawnSyncPb(args);
  if (r.status !== 0) {
    failures.push(label);
    log(`✗ ${label}`);
    const tail = ((r.stderr || "") + (r.stdout || "")).trim().split("\n").slice(-10).join("\n");
    if (tail) log("  " + tail.replace(/\n/g, "\n  "));
    return false;
  }
  log(`✓ ${label}`);
  return true;
}

function spawnSyncPb(args, input) {
  /* 用 spawnSync 语义但通过 spawn 收集输出，避免 Windows 下的 shell 转义 */
  const { spawnSync } = require("node:child_process");
  return spawnSync(pbBin, args, { windowsHide: true, encoding: "utf8", timeout: 180000, ...(input ? { input } : {}) });
}
const require = (await import("node:module")).createRequire(import.meta.url);

async function waitHealth(base, tries = process.platform === "win32" ? 240 : 80) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(base + "/api/health", { signal: AbortSignal.timeout(1000) });
      if (r.ok) return true;
    } catch {
      /* 仍在启动 */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("临时 PocketBase 未就绪: " + base);
}

async function authToken(base) {
  const res = await fetch(base + "/api/collections/_superusers/auth-with-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: SUPER_EMAIL, password: SUPER_PASS }),
  });
  const body = await res.json().catch(() => null);
  if (!body?.token) throw new Error("演练超管登录失败: " + JSON.stringify(body));
  return body.token;
}

/** 起临时实例 → 执行 fn(base, token) → 关实例 */
async function withServer(dataDir, port, migrationDir, fn, extraArgs = []) {
  const proc = spawnTestPocketBase(pbBin, SUPER_EMAIL, [`--http=127.0.0.1:${port}`, `--dir=${dataDir}`, `--migrationsDir=${migrationDir}`, ...extraArgs],
    { stdio: "ignore" }
  );
  try {
    const base = `http://127.0.0.1:${port}`;
    await waitHealth(base);
    const token = await authToken(base);
    return await fn(base, token);
  } finally {
    proc.kill();
    await new Promise((r) => setTimeout(r, 400));
  }
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lemo-migr-"));

// 新建和升级都要验证索引与触发器实际存在。历史回滚后则核对本批对象均已撤销。
function verifyAuthorAndMessageSchema(directory, installed) {
  const db = new DatabaseSync(path.join(directory, "data.db"), { readOnly: true });
  try {
    const migrations = db.prepare("SELECT file FROM _migrations");
    const applied = new Set(migrations.all().map(row => row.file));
    // 并行开发可能产生相同时间前缀。按完整文件名核对本轮迁移，防止漏登其中一份。
    for (const file of allMigrations.filter(f => f.slice(0, 10) >= "1800014300")) {
      if (applied.has(file) !== installed) throw new Error("迁移登记不匹配 " + file);
    }
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE name = ? AND type = ?");
    for (const [type, names] of [
      ["trigger", ["lemo_agent_parent_insert", "lemo_agent_parent_move", "lemo_agent_conversation_delete"]],
      ["index", ["idx_mod_days_author_day", "idx_author_public_notes", "idx_owner_public_likes"]],
    ]) {
      for (const name of names) {
        if (Boolean(exists.get(name, type)) !== installed) throw new Error("数据库对象不匹配 " + name);
      }
    }
    log(installed ? "✓ 作者查询索引和会话约束已安装" : "✓ 作者查询索引和会话约束已回滚");
  } finally {
    db.close();
  }
}

/* ---------------- ① 全新库 ---------------- */
const freshDir = path.join(tmpRoot, "fresh");
fs.mkdirSync(freshDir, { recursive: true });
log(`\n① 全新库初始化（${allMigrations.length} 条迁移）`);
runPb(["migrate", "up", `--dir=${freshDir}`, `--migrationsDir=${migrationsDir}`], "全新库：全量迁移");
runPb(["superuser", "upsert", SUPER_EMAIL, SUPER_PASS, `--dir=${freshDir}`, `--migrationsDir=${migrationsDir}`], "全新库：创建演练超管");

const expected = [
  { collection: "upload_jobs", fields: ["leaseOwner", "leaseUntil", "leaseToken", "retryBase"] },
  { collection: "mod_parts", fields: ["processedKey", "pieceCount", "rev", "fitText"] },
  { collection: "agent_usage_requests", fields: ["requestId", "state", "knowledgeMetrics"] },
  { collection: "processing_workers", fields: ["email"] },
  /* R-12 复审：业务限流独立原子计数表（限流判定只认这张表，不再数业务记录） */
  { collection: "rate_counters", fields: ["bucket", "windowStart", "count"] },
  /* R-11 复审：媒体配额账本（迁移 1798800000 建表 + ownerId 唯一索引）
     P12 复审：加 version 列（recalc 乐观并发控制的 CAS 基线，迁移 1798800003） */
  {
    collection: "media_usage",
    fields: ["ownerId", "bytes", "files", "reservedBytes", "reservedFiles", "version", "created", "updated"],
    indexes: ["idx_media_usage_owner"],
  },
  /* P2-E：agent_messages 的可选 citations（旧行保持 null/空，不重写正文） */
  { collection: "agent_messages", fields: ["citations", "content", "role"] },
];

verifyAuthorAndMessageSchema(freshDir, true);
const freshCollections = await withServer(freshDir, 18111, migrationsDir, async (base, token) => {
  const res = await fetch(base + "/api/collections?perPage=200", { headers: { Authorization: token } });
  return res.json();
});

for (const item of expected) {
  const col = freshCollections?.items?.find((c) => c.name === item.collection);
  if (!col) {
    failures.push("全新库缺少集合 " + item.collection);
    log(`✗ 集合 ${item.collection} 存在`);
    continue;
  }
  const names = (col.fields || []).map((f) => f.name);
  const missing = item.fields.filter((f) => !names.includes(f));
  if (missing.length) {
    failures.push(`全新库 ${item.collection} 缺字段 ${missing.join(",")}`);
    log(`✗ 集合 ${item.collection} 字段完整（缺 ${missing.join(",")}）`);
  } else {
    log(`✓ 集合 ${item.collection} 字段完整（${item.fields.join(",")}）`);
  }
  /* 可选：索引字面量断言（R-11 的 ownerId 唯一索引是原子 UPSERT 的冲突目标） */
  for (const index of item.indexes || []) {
    const indexSql = (col.indexes || []).join(" ");
    if (indexSql.includes(index)) log(`✓ 集合 ${item.collection} 索引 ${index} 存在`);
    else {
      failures.push(`全新库 ${item.collection} 缺索引 ${index}`);
      log(`✗ 集合 ${item.collection} 索引 ${index} 存在`);
    }
  }
}
const freshIndexes = (freshCollections?.items?.find((c) => c.name === "mod_parts")?.indexes || []).join(" ");
if (freshIndexes.includes("idx_mod_parts_published_author")) log("✓ 设计师聚合索引存在");
else {
  failures.push("全新库缺少 idx_mod_parts_published_author");
  log("✗ 设计师聚合索引存在");
}
/* R-12 复审：rate_counters 的 UNIQUE(bucket,windowStart) 是 ON CONFLICT 原子占位的锚点，
   索引没落库 = 限流写会直接报错（不是降级，是全站 503） */
const rateIndexes = (freshCollections?.items?.find((c) => c.name === "rate_counters")?.indexes || []).join(" ");
if (rateIndexes.includes("idx_rate_counters_bucket_window")) log("✓ 限流计数表唯一索引存在");
else {
  failures.push("全新库缺少 idx_rate_counters_bucket_window");
  log("✗ 限流计数表唯一索引存在");
}

/* ---------------- ② 存量库升级 ---------------- */
log(`\n② 存量库升级（#91 基线 ${oldMigrations.length} 条，含 1798300000 → 再全量 ${allMigrations.length} 条）`);
const upgradeDir = path.join(tmpRoot, "upgrade");
const oldDir = path.join(tmpRoot, "migrations-old");
fs.mkdirSync(upgradeDir, { recursive: true });
fs.mkdirSync(oldDir, { recursive: true });
for (const f of oldMigrations) fs.copyFileSync(path.join(migrationsDir, f), path.join(oldDir, f));

runPb(["migrate", "up", `--dir=${upgradeDir}`, `--migrationsDir=${oldDir}`], "存量库：应用旧迁移集合");
runPb(["superuser", "upsert", SUPER_EMAIL, SUPER_PASS, `--dir=${upgradeDir}`, `--migrationsDir=${oldDir}`], "存量库：创建演练超管");

const marker = "migration-drill-" + Date.now();
const seeded = await withServer(upgradeDir, 18112, oldDir, async (base, token) => {
  const post = async (collection, body) => {
    const res = await fetch(base + `/api/collections/${collection}/records`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token },
      body: JSON.stringify(body),
    });
    const parsed = await res.json();
    if (res.status !== 200) throw new Error(`旧库播种失败 ${collection}: ${JSON.stringify(parsed)}`);
    return parsed;
  };
  const part = await post("mod_parts", {
    authorId: "drill_author",
    title: marker,
    glbKey: "",
    status: "hidden",
    license: "online",
  });
  /* P2-E：存量库升级前写入一条**没有 citations 字段**的旧消息 */
  const conversation = await post("agent_conversations", {
    ownerId: "drill_owner",
    title: marker,
    lastMessageAt: new Date().toISOString(),
  });
  const message = await post("agent_messages", {
    conversationId: conversation.id,
    ownerId: "drill_owner",
    role: "user",
    content: "legacy-message-" + marker,
    status: "done",
  });
  /* R3：升级前写入真实额度请求行与日账本行，回滚后必须完整保留。 */
  const usageRequest = await post("agent_usage_requests", {
    requestId: "drill-" + marker,
    ownerId: "drill_owner",
    date: "2026-12-10",
    state: "settled",
    inputTokens: 7,
    outputTokens: 9,
    settleStatus: "done",
    remaining: 19,
  });
  const usageDaily = await post("agent_usage_daily", {
    ownerId: "drill_owner",
    date: "2026-12-10",
    requestCount: 1,
    tokenUsage: 16,
  });
  return {
    partId: String(part.id),
    conversationId: String(conversation.id),
    messageId: String(message.id),
    usageRequestId: String(usageRequest.id),
    usageDailyId: String(usageDaily.id),
  };
});
log(`✓ 存量库播种 part/agent/usage 行（agent=${seeded.messageId}）`);

runPb(["migrate", "up", `--dir=${upgradeDir}`, `--migrationsDir=${migrationsDir}`], "存量库：升级到全量迁移");

verifyAuthorAndMessageSchema(upgradeDir, true);
const upgraded = await withServer(upgradeDir, 18113, migrationsDir, async (base, token) => {
  const get = async (path) => (await fetch(base + path, { headers: { Authorization: token } })).json();
  const rec = await get(`/api/collections/mod_parts/records/${seeded.partId}`);
  const message = await get(`/api/collections/agent_messages/records/${seeded.messageId}`);
  const usageRequest = await get(`/api/collections/agent_usage_requests/records/${seeded.usageRequestId}`);
  const usageDaily = await get(`/api/collections/agent_usage_daily/records/${seeded.usageDailyId}`);
  const cols = await get("/api/collections?perPage=200");
  return { rec, message, usageRequest, usageDaily, cols };
});

if (upgraded.rec?.id === seeded.partId && upgraded.rec?.title === marker) log("✓ 升级后旧数据保留");
else {
  failures.push("升级后旧数据丢失");
  log("✗ 升级后旧数据保留");
}
if (upgraded.message?.id === seeded.messageId && upgraded.message?.content === "legacy-message-" + marker) {
  log("✓ 升级后旧 agent 消息保留（citations 为空可选字段）");
} else {
  failures.push("升级后旧 agent 消息丢失/被改写");
  log("✗ 升级后旧 agent 消息保留");
}

/* #91 基线（1798300000 只有 raw SQL）→ 1798400000 向前修复后：
   schema 里必须登记该索引，且迁移可重复执行（幂等） */
const upParts = upgraded.cols?.items?.find((c) => c.name === "mod_parts");
const upIndexSql = (upParts?.indexes || []).join(" ");
if (upIndexSql.includes("idx_mod_parts_published_author")) log("✓ 升级后 schema 已登记聚合索引");
else {
  failures.push("升级后 schema 未登记 idx_mod_parts_published_author");
  log("✗ 升级后 schema 已登记聚合索引");
}
const idempotent = spawnSyncPb(["migrate", "up", `--dir=${upgradeDir}`, `--migrationsDir=${migrationsDir}`]);
if (idempotent.status === 0) log("✓ 升级后重复执行迁移幂等");
else {
  failures.push("升级后重复执行迁移失败");
  log("✗ 升级后重复执行迁移幂等");
}

const upJobs = upgraded.cols?.items?.find((c) => c.name === "upload_jobs");
const upFields = (upJobs?.fields || []).map((f) => f.name);
const missingAfter = ["leaseToken", "leaseUntil", "retryBase", "leaseOwner"].filter((f) => !upFields.includes(f));
if (missingAfter.length) {
  failures.push("升级后 upload_jobs 缺字段 " + missingAfter.join(","));
  log(`✗ 升级后新字段就位（缺 ${missingAfter.join(",")}）`);
} else {
  log("✓ 升级后新字段就位（leaseToken/leaseUntil/retryBase/leaseOwner）");
}

/* ---------------- ③ PR #138 单批回滚：只撤销 1799000000 knowledgeMetrics ----------------
   PR #137 的 citations/历史引用数据/消息正文必须保留；额度请求行与账本必须完整。 */
const upAgent = upgraded.cols?.items?.find((c) => c.name === "agent_messages");
const upCitationField = (upAgent?.fields || []).find((f) => f.name === "citations");
if (upCitationField) log("✓ 升级后 agent_messages.citations 就位");
else {
  failures.push("升级后 agent_messages 缺 citations 字段");
  log("✗ 升级后 agent_messages.citations 就位");
}
if (upCitationField?.hidden === true) log("✓ citations 在 schema 层 hidden（浏览器直读不可见）");
else {
  failures.push("citations 字段未设为 hidden");
  log("✗ citations 字段 hidden");
}
const upUsage = upgraded.cols?.items?.find((c) => c.name === "agent_usage_requests");
if ((upUsage?.fields || []).some((f) => f.name === "knowledgeMetrics")) {
  log("✓ 升级后 agent_usage_requests.knowledgeMetrics 就位");
} else {
  failures.push("升级后 agent_usage_requests 缺 knowledgeMetrics 字段");
  log("✗ 升级后 agent_usage_requests.knowledgeMetrics 就位");
}

// 精确退回 #138 完成时的版本，防止新增迁移后下方的 down 1 撤销了错误的批次。
for (const file of allMigrations.filter(f => f.slice(0, 10) > "1799000000").reverse()) {
  const down = spawnSyncPb(["migrate", "down", "1", `--dir=${upgradeDir}`, `--migrationsDir=${migrationsDir}`], "y\n");
  if (down.status !== 0) throw new Error(file + " 回滚失败：" + down.stdout + down.stderr);
}
verifyAuthorAndMessageSchema(upgradeDir, false);
const downOne = spawnSyncPb(["migrate", "down", "1", `--dir=${upgradeDir}`, `--migrationsDir=${migrationsDir}`], "y\n");
if (downOne.status === 0) log("✓ #138 单批回滚：down 1 成功（仅撤销 knowledgeMetrics）");
else {
  failures.push("#138 单批回滚 down 1 失败");
  log("✗ #138 单批回滚：down 1 成功");
}
/* 回滚后从迁移目录里拿掉 1799000000 再启动，避免 serve 自动补回。 */
const singleRollbackDir = path.join(tmpRoot, "migrations-single");
fs.mkdirSync(singleRollbackDir, { recursive: true });
for (const f of allMigrations) {
  if (f.slice(0, 10) < "1799000000") fs.copyFileSync(path.join(migrationsDir, f), path.join(singleRollbackDir, f));
}
const single = await withServer(upgradeDir, 18115, singleRollbackDir, async (base, token) => {
  const get = async (path) => (await fetch(base + path, { headers: { Authorization: token } })).json();
  return {
    cols: await get("/api/collections?perPage=200"),
    message: await get(`/api/collections/agent_messages/records/${seeded.messageId}`),
    usageRequest: await get(`/api/collections/agent_usage_requests/records/${seeded.usageRequestId}`),
    usageDaily: await get(`/api/collections/agent_usage_daily/records/${seeded.usageDailyId}`),
  };
}, ["--automigrate=false"]);
const singleUsage = single.cols?.items?.find((c) => c.name === "agent_usage_requests");
const singleAgent = single.cols?.items?.find((c) => c.name === "agent_messages");
if (singleUsage && !(singleUsage.fields || []).some((f) => f.name === "knowledgeMetrics")) {
  log("✓ #138 单批回滚后 knowledgeMetrics 已移除");
} else {
  failures.push("#138 单批回滚后 knowledgeMetrics 仍在");
  log("✗ #138 单批回滚后 knowledgeMetrics 已移除");
}
if ((singleAgent?.fields || []).some((f) => f.name === "citations")) {
  log("✓ #138 单批回滚保留 PR #137 citations 字段");
} else {
  failures.push("#138 单批回滚误删 citations 字段");
  log("✗ #138 单批回滚保留 PR #137 citations 字段");
}
if (single.message?.id === seeded.messageId && single.message?.content === "legacy-message-" + marker) {
  log("✓ #138 单批回滚后消息正文保留");
} else {
  failures.push("#138 单批回滚后消息正文丢失");
  log("✗ #138 单批回滚后消息正文保留");
}
if (single.usageRequest?.id === seeded.usageRequestId && single.usageRequest?.state === "settled" &&
    single.usageRequest?.inputTokens === 7 && single.usageRequest?.outputTokens === 9) {
  log("✓ #138 单批回滚后额度请求行与结算状态完整");
} else {
  failures.push("#138 单批回滚后额度请求行损坏");
  log("✗ #138 单批回滚后额度请求行与结算状态完整");
}
if (single.usageDaily?.id === seeded.usageDailyId && single.usageDaily?.requestCount === 1 &&
    single.usageDaily?.tokenUsage === 16) {
  log("✓ #138 单批回滚后额度账本数据完整");
} else {
  failures.push("#138 单批回滚后额度账本数据损坏");
  log("✗ #138 单批回滚后额度账本数据完整");
}

/* ---------------- ④ P2-E/F 整体回滚演练（仅演练，不是 #138 单批指令） ---------------- */
const downTwo = spawnSyncPb(["migrate", "down", "1", `--dir=${upgradeDir}`, `--migrationsDir=${migrationsDir}`], "y\n");
if (downTwo.status === 0) log("✓ 整体回滚演练：再 down 1 成功（撤销 citations）");
else {
  failures.push("整体回滚演练 down 1 失败");
  log("✗ 整体回滚演练：再 down 1 成功");
}
const rollbackDir = path.join(tmpRoot, "migrations-rollback");
fs.mkdirSync(rollbackDir, { recursive: true });
for (const f of allMigrations) {
  if (f.slice(0, 10) < "1798900000") {
    fs.copyFileSync(path.join(migrationsDir, f), path.join(rollbackDir, f));
  }
}
const rolled = await withServer(upgradeDir, 18114, rollbackDir, async (base, token) => {
  const cols = await (await fetch(base + "/api/collections?perPage=200", { headers: { Authorization: token } })).json();
  const message = await (await fetch(base + `/api/collections/agent_messages/records/${seeded.messageId}`, { headers: { Authorization: token } })).json();
  return { cols, message };
}, ["--automigrate=false"]);
const rolledAgent = rolled.cols?.items?.find((c) => c.name === "agent_messages");
if (rolledAgent && !(rolledAgent.fields || []).some((f) => f.name === "citations")) {
  log("✓ 整体回滚演练后 citations 字段已移除");
} else {
  failures.push("整体回滚演练后 citations 字段仍在");
  log("✗ 整体回滚演练后 citations 字段已移除");
}
if (rolled.message?.id === seeded.messageId && rolled.message?.content === "legacy-message-" + marker) {
  log("✓ 整体回滚演练后旧 agent 消息正文保留");
} else {
  failures.push("整体回滚演练后旧 agent 消息丢失");
  log("✗ 整体回滚演练后旧 agent 消息正文保留");
}

if (!keep) fs.rmSync(tmpRoot, { recursive: true, force: true });
else log(`\n保留临时目录：${tmpRoot}`);

if (failures.length) {
  console.error(`\nMIGRATION DRILL FAIL（${failures.length} 项）`);
  for (const f of failures) console.error(" - " + f);
  process.exit(1);
}
console.log("\nMIGRATION DRILL PASS（全新库 + 存量升级）");
