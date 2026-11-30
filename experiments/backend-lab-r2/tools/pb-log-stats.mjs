/**
 * 统计 PB 实验库最近请求日志的状态码分布（用于解释压测失败率）。
 * 用法：node tools/pb-log-stats.mjs <data.db> [分钟数，默认 20]
 */
import { DatabaseSync } from "node:sqlite";

const dbPath = process.argv[2];
const minutes = Number(process.argv[3] ?? 20);
if (!dbPath) {
  console.error("用法: node tools/pb-log-stats.mjs <data.db> [分钟]");
  process.exit(2);
}
const db = new DatabaseSync(dbPath, { readOnly: true });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'")
  .all().map((r) => r.name);
const logTable = tables.includes("_logs") ? "_logs" : null;
if (!logTable) {
  console.log(`没有 _logs 表；现有表：${tables.filter((t) => t.startsWith("_")).join(",")}`);
  process.exit(0);
}
console.log("columns:", db.prepare("PRAGMA table_info(_logs)").all().map((c) => c.name).join(","));
console.log("status distribution:");
console.log(db.prepare(
  `SELECT status, COUNT(*) AS c FROM _logs WHERE created > datetime('now', ?) GROUP BY status ORDER BY c DESC`
).all(`-${minutes} minutes`));
console.log("recent >=400:");
console.log(db.prepare(
  `SELECT status, message, substr(data,1,200) AS data, created FROM _logs WHERE status >= 400 ORDER BY created DESC LIMIT 8`
).all());
db.close();
