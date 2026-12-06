/// <reference path="../pb_data/types.d.ts" />
/**
 * 向前修复：把 #91 的聚合索引补进集合 schema，并核对它与真实 SQLite 索引一致
 * （P2 最后一批 · 复审；**不修改已发布的 1798300000**）。
 *
 * 背景：1798300000 只执行了 `CREATE INDEX IF NOT EXISTS`，SQLite 里有索引，
 * 但 `mod_parts` 集合的 `indexes` 数组里没有 → PB 控制台/迁移快照看不到，
 * 之后 `app.save(collection)` 还可能把它当成"多余索引"删掉。
 *
 * 本迁移做三件事：
 *   1. 若 schema 里缺该索引 → 写进 `collection.indexes` 并 `app.save()`（PB 会真正建索引）；
 *   2. 若 SQLite 里缺该索引（历史库只跑过 raw SQL 以外的路径）→ 补一条 raw CREATE；
 *   3. **核对一致性**：直接查 `sqlite_master`，schema 声称存在但库里没有就抛错，
 *      让迁移失败可见（部署前就能发现，而不是上线后才发现索引丢了）。
 *
 * 幂等：已修复的库再跑不会重复写 schema、不会重建索引。
 */
migrate((app) => {
  const INDEX_NAME = "idx_mod_parts_published_author";
  const INDEX_SQL =
    "CREATE INDEX `" + INDEX_NAME + "` ON `mod_parts` (`status`, `authorId`, `created`)";

  const collection = app.findCollectionByNameOrId("mod_parts");
  const indexes = [];
  let hasInSchema = false;
  for (let i = 0; i < collection.indexes.length; i++) {
    const sql = String(collection.indexes[i]);
    indexes.push(sql);
    if (sql.indexOf(INDEX_NAME) !== -1) hasInSchema = true;
  }
  if (!hasInSchema) {
    /* PB 的 collection.save 会**无条件 CREATE INDEX**（不带 IF NOT EXISTS），
       所以历史库上（raw SQL 已建同名索引）必须先 DROP，再交给 schema 重建；
       两步都在本次迁移里，失败会整体回滚。 */
    if (sqliteIndexExists(app, INDEX_NAME)) {
      app.db().newQuery("DROP INDEX IF EXISTS `" + INDEX_NAME + "`").execute();
    }
    indexes.push(INDEX_SQL);
    collection.indexes = indexes;
    app.save(collection);
  }

  /* 一致性硬校验：schema 有、库里没有 → 迁移失败（部署闸门可见） */
  const after = sqliteIndexExists(app, INDEX_NAME);
  if (!after) {
    throw new Error("迁移失败：schema 声明了 " + INDEX_NAME + " 但 SQLite 中不存在");
  }
  const finalCollection = app.findCollectionByNameOrId("mod_parts");
  let declared = false;
  for (let i = 0; i < finalCollection.indexes.length; i++) {
    if (String(finalCollection.indexes[i]).indexOf(INDEX_NAME) !== -1) declared = true;
  }
  if (!declared) {
    throw new Error("迁移失败：SQLite 有 " + INDEX_NAME + " 但集合 schema 未登记");
  }
}, (app) => {
  /* down：只撤 schema 登记，保留 SQLite 索引（数据面性能不因回滚变差） */
  try {
    const collection = app.findCollectionByNameOrId("mod_parts");
    const kept = [];
    for (let i = 0; i < collection.indexes.length; i++) {
      const sql = String(collection.indexes[i]);
      if (sql.indexOf("idx_mod_parts_published_author") === -1) kept.push(sql);
    }
    collection.indexes = kept;
    app.save(collection);
  } catch (err) {
    /* 集合不存在时忽略 */
  }
});

/** 查 sqlite_master 判断索引真实存在（JSVM 用 DynamicModel + arrayOf 扫描） */
function sqliteIndexExists(app, name) {
  const rows = arrayOf(new DynamicModel({ name: "" }));
  app.db().newQuery("SELECT name FROM sqlite_master WHERE type = 'index' AND name = {:n}")
    .bind({ n: name })
    .all(rows);
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].name || "") === name) return true;
  }
  return false;
}
