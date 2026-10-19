/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次5④：兑现批次2 暂缓项另一半（见 1792343520 注释）——build_sessions
 *   UNIQUE(ownerId,modelId)。范式照抄 1792441602（三步，顺序敏感，同一迁移内完成）：
 *
 *   ① dedupe：同 (ownerId,modelId) 组只保留最早一行（findAllRecords 默认序 ≈
 *      插入序/rowid；created 可能是零日期不可靠，同 1792441602 头注释）。
 *      保首行与前端 upsertSession 的 getFirstListItem 命中行为一致——留下的正是
 *      应用层一直在更新的那行，多余行是并发窗口（自动保存 effect × migrateAndPull
 *      × 多标签页）漏出的死数据，删除无副作用。
 *   ② 索引置换：移除旧非唯一 idx_build_sessions_owner_model（同列前缀，UNIQUE
 *      完全覆盖其查询作用），加 UNIQUE(ownerId,modelId)。服务端兜底：get-then-create
 *      非原子竞态（core.ts upsertSession）不再产生重复行，输家 create 得 400，
 *      前端 catch 后重查 update（批次5⑯ 配套）。
 * down：还原非唯一索引；① 删掉的重复行不可逆（数据修正性质，注释留痕）。
 */

const OLD_MARKER = "idx_build_sessions_owner_model";
const UNIQUE_MARKER = "idx_build_sessions_unique";

function readIndexes(collection) {
  const arr = [];
  for (let i = 0; i < collection.indexes.length; i++) arr.push(String(collection.indexes[i]));
  return arr;
}

function hasMarker(arr, marker) {
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].indexOf(marker) !== -1) return true;
  }
  return false;
}

migrate((app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("build_sessions");
  } catch (e) {
    return;
  }

  // ① dedupe（幂等：无重复时零删除）
  const seen = {};
  const rows = app.findAllRecords("build_sessions");
  for (const r of rows) {
    if (!r) continue;
    const key = r.getString("ownerId") + "|" + r.getString("modelId");
    if (seen[key]) {
      try { app.delete(r); } catch (e) { /* 已被并发删除：忽略 */ }
      continue;
    }
    seen[key] = true;
  }

  // ② 索引置换（marker 名不以 OLD_MARKER 为子串，indexOf 判定无歧义）
  const idx = readIndexes(col);
  if (!hasMarker(idx, UNIQUE_MARKER)) {
    col.indexes = idx
      .filter((sql) => sql.indexOf(OLD_MARKER) === -1)
      .concat(["CREATE UNIQUE INDEX `" + UNIQUE_MARKER + "` ON `build_sessions` (`ownerId`,`modelId`)"]);
    app.save(col);
  }
}, (app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("build_sessions");
  } catch (e) {
    return;
  }
  const idx = readIndexes(col);
  if (!hasMarker(idx, UNIQUE_MARKER)) return;
  col.indexes = idx
    .filter((sql) => sql.indexOf(UNIQUE_MARKER) === -1)
    .concat(["CREATE INDEX `" + OLD_MARKER + "` ON `build_sessions` (`ownerId`,`modelId`)"]);
  app.save(col);
});
