/**
 * 一次性探查：PB 实验库的 users 认证选项、posts 规则与样例行格式。
 * 用法：node tools/inspect-pb-meta.mjs <data.db>
 */
import { DatabaseSync } from "node:sqlite";

const dbPath = process.argv[2];
if (!dbPath) {
  console.error("用法: node tools/inspect-pb-meta.mjs <data.db>");
  process.exit(2);
}
const db = new DatabaseSync(dbPath, { readOnly: true });
const rows = db.prepare("SELECT name, type, listRule, viewRule, options FROM _collections WHERE name IN ('users','posts','user_interactions')").all();
for (const r of rows) {
  console.log(`--- ${r.name} (${r.type})`);
  console.log(`listRule=${JSON.stringify(r.listRule)}`);
  console.log(`viewRule=${JSON.stringify(r.viewRule)}`);
  console.log(`options=${r.options}`);
}
console.log("--- sample posts");
console.log(db.prepare("SELECT id, legacyId, status, time, lastReplyTime, likes, repliesCount, pinned, tags, photo, created FROM posts LIMIT 2").all());
console.log("--- sample interactions");
console.log(db.prepare("SELECT * FROM user_interactions LIMIT 2").all());
db.close();
