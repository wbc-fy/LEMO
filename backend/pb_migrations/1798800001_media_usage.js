/// <reference path="../pb_data/types.d.ts" />
/**
 * R-11 复审：媒体配额账本集合 `media_usage`（预留 / 结算 / 释放 / 崩溃恢复的权威载体）。
 *
 * 为什么需要一张表：旧实现每次上传都全量扫盘 + 「先读用量再放行」，并发下会双放行。
 * 现在判定收敛成一条原子 UPSERT（条件 WHERE + rowsAffected），账本必须持久化。
 *
 * 字段口径：
 *   - ownerId：媒体归属用户 id（**唯一索引**：一条 SQL 的 UPSERT 依赖它）；
 *   - bytes/files：已结算的真实磁盘占用（由 `_mediaquota.js` 结算 / cron 重算写入）；
 *   - reservedBytes/reservedFiles：在途请求的预留（崩溃残留由 cron 按 updated 超 10 分钟清理）；
 *   - created/updated：autodate（**必须显式补**，PB 建集合不会自动加，LESSONS §八.1）。
 *
 * 权限：五个规则全部 null（只有超管可经 REST 访问）；钩子与 cron 走 `$app` 直写，绕开规则。
 * 失败关闭：集合保存后回读断言字段/索引齐全，缺一即抛错让迁移失败（绝不带缺口启动）。
 * down：删除集合（账本丢失；重建后 cron 会按磁盘重算，可接受）。
 */
migrate((app) => {
  const fields = ["ownerId", "bytes", "files", "reservedBytes", "reservedFiles", "created", "updated"];

  let col = null;
  try {
    col = app.findCollectionByNameOrId("media_usage");
  } catch (e) {
    col = new Collection({
      type: "base",
      name: "media_usage",
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "ownerId", type: "text", required: true, max: 40 },
        { name: "bytes", type: "number", onlyInt: true },
        { name: "files", type: "number", onlyInt: true },
        { name: "reservedBytes", type: "number", onlyInt: true },
        { name: "reservedFiles", type: "number", onlyInt: true },
      ],
    });
  }

  /* 幂等补齐（迁移重放/半失败重跑都安全） */
  const names = col.fields.fieldNames();
  if (names.indexOf("created") === -1) {
    col.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  }
  if (names.indexOf("updated") === -1) {
    col.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  }
  const indexes = col.indexes || [];
  let hasOwnerIndex = false;
  for (let i = 0; i < indexes.length; i += 1) {
    if (String(indexes[i]).indexOf("idx_media_usage_owner") !== -1) hasOwnerIndex = true;
  }
  if (!hasOwnerIndex) {
    col.indexes = indexes.concat([
      "CREATE UNIQUE INDEX `idx_media_usage_owner` ON `media_usage` (`ownerId`)",
    ]);
  }
  app.save(col);

  /* 保存后回读断言：字段与唯一索引必须真的落库（失败关闭，不吞异常） */
  const saved = app.findCollectionByNameOrId("media_usage");
  const savedNames = saved.fields.fieldNames();
  const missing = [];
  for (const name of fields) {
    if (savedNames.indexOf(name) === -1) missing.push(name);
  }
  if (missing.length) {
    throw new Error("media_usage 迁移失败：缺少字段 " + missing.join(","));
  }
  const savedIndexes = (saved.indexes || []).join(" ");
  if (savedIndexes.indexOf("idx_media_usage_owner") === -1) {
    throw new Error("media_usage 迁移失败：缺少 ownerId 唯一索引");
  }
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("media_usage"));
  } catch (e) {
    /* 集合本就不存在：回滚视为成功 */
  }
});
