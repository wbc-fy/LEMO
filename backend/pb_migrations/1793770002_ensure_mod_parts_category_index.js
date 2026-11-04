/// <reference path="../pb_data/types.d.ts" />
/**
 * M1-c 补索引（**不是新字段，是修一条已应用过的旧迁移**）
 *
 * 背景：1793686400 当初用 `collection.indexes.push(...)` 加 `idx_mod_parts_category`，
 * 而 `indexes` 是活视图代理、push 静默不生效（LESSONS §四）——字段加上了、索引没建出、
 * 零报错。文件后来被修正成"读成普通数组→整体赋回"，但**已经应用过它的库不会重跑**
 * （记在 `_migrations` 里，0.40 又没有 /api/db-queries 可改这张表）。
 * 实测三态：本地 `backend/pb_data` 库=修正后首次应用 → 索引在；compose 命名卷库=当年
 * 带缺陷版本应用 → 索引**不在**（11-04 探针抓到）；生产=还没应用过 → 会走修正版。
 *
 * 所以补这一条幂等"确保存在"：有则不动、无则建出。三个库跑完都收敛到同一个形态，
 * 本地与生产的 schema 不再分叉。回滚只删本条建的索引（幂等）。
 */

migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return; // 集合不存在（本条只在 1793600000 之后应用）
  }
  const marker = "idx_mod_parts_category";
  const idx = [];
  for (let i = 0; i < collection.indexes.length; i++) idx.push(String(collection.indexes[i]));
  if (idx.join("\n").indexOf(marker) === -1) {
    idx.push("CREATE INDEX `" + marker + "` ON `mod_parts` (`category`)");
    collection.indexes = idx; // 整体赋回，push 无效（§四）
  }
  app.save(collection);
}, (app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return;
  }
  const marker = "idx_mod_parts_category";
  const idx = [];
  for (let i = 0; i < collection.indexes.length; i++) {
    const s = String(collection.indexes[i]);
    if (s.indexOf(marker) === -1) idx.push(s);
  }
  collection.indexes = idx;
  app.save(collection);
});
