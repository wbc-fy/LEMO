/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次2 性能索引：按前端真实查询模式给 7 个业务集合加非唯一索引
 *   - legacyId：详情查询 getFirstListItem(filter legacyId=…) 的命中列（5 集合）
 *   - ownerId：展柜/我的数据按用户过滤（owned_models / virtual_collectibles / collection_sets）
 *   - authorId：getPostsByAuthor（posts）
 *   - ownerHandle：公开主页 /u/[handle] 拉收藏集（collection_sets）
 *   - 复合 (ownerId,modelId)：build_sessions upsert 查询；(ownerId,kind,postId)：user_interactions toggle/列表
 *
 * 全部为**非唯一**索引 → 存量数据再多也不会建索引失败（无 dedupe、无事务污染风险），幂等（marker 判重）。
 * ⚠️ UNIQUE 约束（(ownerId,kind,postId) / (ownerId,modelId) 的完整性兜底）暂缓到批次4：
 *    需先 dedupe（破坏性删重复行）+ 规避迁移事务污染，且 app 层 upsert 已在查询级保唯一，非关键路径。
 *
 * JSVM API 以 backend/pb_data/types.d.ts 为准：
 *   Collection.indexes 是 JSONArray<string>（extends Array，可遍历/重新赋值）、app.findCollectionByNameOrId、app.save。
 */

// 声明式索引计划：up/down 共用（marker = 索引名，判重与回滚都靠它）
const PLAN = [
  { coll: "owned_models", idx: [
    { marker: "idx_owned_models_legacyId", fields: ["legacyId"] },
    { marker: "idx_owned_models_ownerId", fields: ["ownerId"] },
  ]},
  { coll: "virtual_collectibles", idx: [
    { marker: "idx_virtual_collectibles_legacyId", fields: ["legacyId"] },
    { marker: "idx_virtual_collectibles_ownerId", fields: ["ownerId"] },
  ]},
  { coll: "collection_sets", idx: [
    { marker: "idx_collection_sets_legacyId", fields: ["legacyId"] },
    { marker: "idx_collection_sets_ownerId", fields: ["ownerId"] },
    { marker: "idx_collection_sets_ownerHandle", fields: ["ownerHandle"] },
  ]},
  { coll: "notifications", idx: [
    { marker: "idx_notifications_legacyId", fields: ["legacyId"] },
  ]},
  { coll: "posts", idx: [
    { marker: "idx_posts_legacyId", fields: ["legacyId"] },
    { marker: "idx_posts_authorId", fields: ["authorId"] },
  ]},
  { coll: "build_sessions", idx: [
    { marker: "idx_build_sessions_owner_model", fields: ["ownerId", "modelId"] },
  ]},
  { coll: "user_interactions", idx: [
    { marker: "idx_user_interactions_owner_kind_post", fields: ["ownerId", "kind", "postId"] },
  ]},
];

// 由计划项拼 CREATE INDEX SQL（反引号包标识符，仿 PB 内置索引写法）
function buildSql(coll, spec) {
  const cols = spec.fields.map((f) => "`" + f + "`").join(",");
  return "CREATE INDEX `" + spec.marker + "` ON `" + coll + "` (" + cols + ")";
}

// 读出现有 indexes 为普通数组（保留 PB 内置/前序迁移加的）
function readIndexes(collection) {
  const arr = [];
  for (let i = 0; i < collection.indexes.length; i++) arr.push(String(collection.indexes[i]));
  return arr;
}

migrate((app) => {
  for (const entry of PLAN) {
    let collection;
    try { collection = app.findCollectionByNameOrId(entry.coll); } catch (e) { continue; }
    const arr = readIndexes(collection);
    let changed = false;
    for (const spec of entry.idx) {
      let has = false;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i].indexOf(spec.marker) !== -1) { has = true; break; }
      }
      if (!has) { arr.push(buildSql(entry.coll, spec)); changed = true; }
    }
    if (changed) { collection.indexes = arr; app.save(collection); }
  }
}, (app) => {
  // down：移除本迁移加的全部索引（按 marker 子串过滤，best-effort）
  for (const entry of PLAN) {
    let collection;
    try { collection = app.findCollectionByNameOrId(entry.coll); } catch (e) { continue; }
    const markers = entry.idx.map((s) => s.marker);
    const kept = readIndexes(collection).filter((sql) => {
      for (let i = 0; i < markers.length; i++) {
        if (sql.indexOf(markers[i]) !== -1) return false;
      }
      return true;
    });
    collection.indexes = kept;
    app.save(collection);
  }
})
