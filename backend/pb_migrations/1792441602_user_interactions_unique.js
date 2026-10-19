/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次4③：兑现批次2 暂缓项（见 1792343520 注释）——user_interactions 唯一索引 + posts.likes 回填。
 *
 * 三步（顺序敏感，必须同一迁移内完成）：
 *   ① dedupe：同 (ownerId,kind,postId) 组只保留最早一行，删其余。
 *      "最早"以 findAllRecords 默认返回顺序（≈ 插入顺序/rowid）为准——存量行
 *      created 可能是零日期（autodate 迁移前写入），按 created 排序不可靠。
 *      不先 dedupe 直接建 UNIQUE 会因存量重复行失败。
 *   ② 索引置换：移除旧非唯一 idx_user_interactions_owner_kind_post（同列前缀，
 *      UNIQUE 索引完全覆盖其查询作用），加 UNIQUE(ownerId,kind,postId)。
 *      服务端兜底：并发双击点赞/多设备同刻 toggle 不再产生重复行。
 *   ③ 回填 posts.likes：每帖 likes = count(user_interactions kind=like postId=帖.legacyId)。
 *      此前 likes 从建库起从未被服务端更新（前端只做乐观显示），存量真实帖的
 *      服务端计数与互动表在此对齐；本批起 counters.pb.js 钩子负责增量 ±1。
 *      仅值有变化才 save（少碰 updated 时间戳）。
 * mock 帖（p1 等）在 posts 无行 → 天然不在回填范围（前端保留 mock 静态计数）。
 * down：还原索引（UNIQUE → 非唯一）；① 删掉的重复行与 ③ 的 likes 回填不可逆
 *   （数据修正性质，注释留痕即可）。
 */

const OLD_MARKER = "idx_user_interactions_owner_kind_post";
const UNIQUE_MARKER = "idx_user_interactions_unique";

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
    col = app.findCollectionByNameOrId("user_interactions");
  } catch (e) {
    return;
  }

  // ① dedupe（幂等：无重复时零删除）
  const seen = {};
  const rows = app.findAllRecords("user_interactions");
  for (const r of rows) {
    if (!r) continue;
    const key = r.getString("ownerId") + "|" + r.getString("kind") + "|" + r.getString("postId");
    if (seen[key]) {
      try { app.delete(r); } catch (e) { /* 已被并发删除：忽略 */ }
      continue;
    }
    seen[key] = true;
  }

  // ② 索引置换
  const idx = readIndexes(col);
  if (!hasMarker(idx, UNIQUE_MARKER)) {
    col.indexes = idx
      .filter((sql) => sql.indexOf(OLD_MARKER) === -1)
      .concat(["CREATE UNIQUE INDEX `" + UNIQUE_MARKER + "` ON `user_interactions` (`ownerId`,`kind`,`postId`)"]);
    app.save(col);
  }

  // ③ 回填 posts.likes（dedupe 后的全量互动表，内存计数，演示规模足够）
  const interactions = app.findAllRecords("user_interactions");
  const posts = app.findAllRecords("posts");
  for (const p of posts) {
    if (!p) continue;
    const legacyId = p.getString("legacyId");
    if (!legacyId) continue;
    let n = 0;
    for (const it of interactions) {
      if (it && it.getString("kind") === "like" && it.getString("postId") === legacyId) n++;
    }
    if (p.getInt("likes") !== n) {
      p.set("likes", n);
      try { app.save(p); } catch (e) { /* 单帖失败不阻断其余 */ }
    }
  }
}, (app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("user_interactions");
  } catch (e) {
    return;
  }
  const idx = readIndexes(col);
  if (!hasMarker(idx, UNIQUE_MARKER)) return;
  col.indexes = idx
    .filter((sql) => sql.indexOf(UNIQUE_MARKER) === -1)
    .concat(["CREATE INDEX `" + OLD_MARKER + "` ON `user_interactions` (`ownerId`,`kind`,`postId`)"]);
  app.save(col);
});
