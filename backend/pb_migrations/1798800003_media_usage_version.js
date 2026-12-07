/// <reference path="../pb_data/types.d.ts" />
/**
 * P12 复审：媒体配额账本加 `version` 数字列（recalc 乐观并发控制 / CAS 的版本基线）。
 *
 * 为什么需要：`recalc()` 先全量扫盘（上万条记录时耗时可观），再按快照无条件写回
 * `bytes/files`。扫描期间发生的 reserve/settle/release/delete 结算会被旧快照覆盖，
 * 账本倒退（可能让已用额度变小 → 突破配额，或变大 → 误拒）。修复方式：
 *   - `reserve`/`release`/`settle` 每次成功写入都在同一条 SQL 内 `version = COALESCE(version,0)+1`；
 *   - `recalc` 扫描前读出 `ownerId → version` 快照，写回带 `AND COALESCE(version,0) = {:v}`；
 *     `rowsAffected=0` 表示扫描期间被并发改过 → 跳过（cron 下一轮再算），绝不覆盖。
 *
 * 字段口径：
 *   - version：单调递增的写版本号（number/onlyInt，默认语义 0；NumberField 无 default 选项，
 *     存量行由本迁移回填 0，读取侧一律 `COALESCE(version,0)` 兜底）。
 *
 * 失败关闭：保存后回读断言字段存在且 `type()` 为 number，并断言存量行已回填（不允许残留 NULL）；
 * 任一不满足直接抛错让迁移失败（绝不带缺口启动）。down 段移除该列（可回滚）。
 */
migrate((app) => {
  const col = app.findCollectionByNameOrId("media_usage");

  /* 幂等补齐（迁移重放/半失败重跑都安全） */
  const names = col.fields.fieldNames();
  if (names.indexOf("version") === -1) {
    col.fields.add(new NumberField({ name: "version", onlyInt: true }));
  }
  app.save(col);

  /* 存量行回填 0（不吞异常：回填失败会让迁移失败，而不是带着 NULL 上线） */
  app.db().newQuery("UPDATE `media_usage` SET `version` = 0 WHERE `version` IS NULL").execute();

  /* 保存后回读断言：字段必须真的落库、类型正确、存量行已回填。
     ⚠️ JSVM 里 Field.type 是方法不是属性，`String(field.type())` 才是 "number"（LESSONS §八.59）。 */
  const saved = app.findCollectionByNameOrId("media_usage");
  const field = saved.fields.getByName("version");
  if (!field) {
    throw new Error("media_usage 迁移失败：缺少字段 version");
  }
  const typeName = String(field.type());
  if (typeName !== "number") {
    throw new Error("media_usage 迁移失败：version 字段类型不是 number（实际 " + typeName + "）");
  }
  const rows = arrayOf(new DynamicModel({ n: 0 }));
  app.db().newQuery("SELECT COUNT(*) AS n FROM `media_usage` WHERE `version` IS NULL").all(rows);
  if (rows.length !== 1) {
    throw new Error("media_usage 迁移失败：version 回填断言查询无结果");
  }
  const remaining = Number(rows[0].n);
  if (remaining > 0) {
    throw new Error("media_usage 迁移失败：" + remaining + " 行 version 仍为 NULL");
  }
}, (app) => {
  try {
    const col = app.findCollectionByNameOrId("media_usage");
    if ((col.fields.fieldNames() || []).indexOf("version") !== -1) {
      col.fields.removeByName("version");
      app.save(col);
    }
  } catch (e) {
    /* 集合不存在：回滚视为成功 */
  }
});
