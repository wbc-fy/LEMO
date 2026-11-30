/**
 * 给 PocketBase 实验库补复合索引（仅实验用，不改仓库迁移）。
 *
 * 目的：区分「SQLite 本身慢」与「PB 现有迁移缺复合索引」。真实生产若保留 PB，
 * 应把等价索引写进新迁移；本脚本只用于对照实验，可重复执行。
 *
 * 用法（PB 停止时）：
 *   docker compose stop pocketbase
 *   docker compose run --rm -v "$PWD/tools:/tools:ro" --entrypoint node \
 *     --rm pb-load --experimental-sqlite /tools/pb-add-indexes.mjs /pb/pb_data/data.db
 * 或本机对 SQLite 副本执行：node tools/pb-add-indexes.mjs <data.db>
 */
import { DatabaseSync } from "node:sqlite";

const dbPath = process.argv[2];
if (!dbPath) {
  console.error("用法: node tools/pb-add-indexes.mjs <data.db>");
  process.exit(2);
}

const db = new DatabaseSync(dbPath);
const indexes = [
  ["idx_lab_feed_lastreply", "posts", "status, isAd, pinned DESC, lastReplyTime DESC, id DESC"],
  ["idx_lab_feed_newest", "posts", "status, isAd, pinned DESC, time DESC, id DESC"],
  ["idx_lab_feed_hot", "posts", "status, isAd, pinned DESC, repliesCount DESC, likes DESC, id DESC"],
  // 与上面等价但去掉 isAd：`isAd != true` 不是等值约束，会让 SQLite 放弃按索引顺序扫描。
  ["idx_lab_feed_lastreply2", "posts", "status, pinned DESC, lastReplyTime DESC, id DESC"],
  ["idx_lab_feed_newest2", "posts", "status, pinned DESC, time DESC, id DESC"],
  ["idx_lab_feed_hot2", "posts", "status, pinned DESC, repliesCount DESC, likes DESC, id DESC"],
];
for (const [name, table, cols] of indexes) {
  db.exec(`CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${cols})`);
  console.log(`[index] ${name} ON ${table} (${cols})`);
}
db.exec("ANALYZE");
console.log("[index] ANALYZE done");
for (const name of indexes.map((x) => x[0])) {
  const row = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND name=?").get(name);
  console.log(`[verify] ${row?.name}: ${row?.sql}`);
}
db.close();
