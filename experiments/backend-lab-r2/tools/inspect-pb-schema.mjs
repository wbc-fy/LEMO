/**
 * 查看 PocketBase 实验库的 SQLite 表结构（只读）。
 * 用法：node tools/inspect-pb-schema.mjs <data.db 路径> [表名...]
 * 用途：种子装载脚本要直写 PB 的 SQLite，先确认列名/类型/非空约束，别凭记忆。
 */
import { DatabaseSync } from "node:sqlite";

const [dbPath, ...only] = process.argv.slice(2);
if (!dbPath) {
  console.error("用法: node tools/inspect-pb-schema.mjs <data.db> [表名...]");
  process.exit(2);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
  .all()
  .map((r) => r.name);
console.log(`TABLES(${tables.length}): ${tables.join(",")}`);

const wanted = only.length ? only : ["posts", "user_interactions", "users", "_collections"];
for (const t of wanted) {
  if (!tables.includes(t)) {
    console.log(`--- ${t}: MISSING`);
    continue;
  }
  console.log(`--- ${t}`);
  for (const c of db.prepare(`PRAGMA table_info(${JSON.stringify(t)})`).all()) {
    console.log(
      `  ${c.name} ${c.type}${c.notnull ? " NOT NULL" : ""}${c.pk ? " PK" : ""} default=${c.dflt_value}`
    );
  }
}
db.close();
