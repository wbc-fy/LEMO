/**
 * 查看 PB 实验库上论坛查询的 SQLite 执行计划（只读副本）。
 * 用法：node tools/pb-query-plan.mjs <data.db>
 */
import { DatabaseSync } from "node:sqlite";

const dbPath = process.argv[2];
if (!dbPath) {
  console.error("用法: node tools/pb-query-plan.mjs <data.db>");
  process.exit(2);
}
const db = new DatabaseSync(dbPath, { readOnly: true });
const queries = [
  "SELECT * FROM posts WHERE status='published' ORDER BY pinned DESC, lastReplyTime DESC LIMIT 20",
  'SELECT * FROM posts WHERE status="published" ORDER BY pinned DESC, lastReplyTime DESC LIMIT 20',
  "SELECT * FROM posts WHERE status='published' AND isAd!=1 ORDER BY pinned DESC, lastReplyTime DESC LIMIT 20",
  "SELECT COUNT(*) FROM posts WHERE status='published'",
  "SELECT COUNT(*) FROM posts WHERE status='published' AND isAd!=1",
];
for (const q of queries) {
  console.log(`--- ${q}`);
  for (const row of db.prepare(`EXPLAIN QUERY PLAN ${q}`).all()) {
    console.log(`  ${row.detail}`);
  }
}
db.close();
