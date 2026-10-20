/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次9②：posts + repliesCount（真实回复计数，含楼中楼全部行）+ 索引预铺。
 *
 * 为什么需要：详情页互动条 commentCount 原先只算 posts.comments 内嵌 mock 数组长度
 *   （批次9 调研实读的 bug——真实评论行在 comments 集合，内嵌数组是批次3 前的遗留），
 *   列表页回复数 likewise 无真值。repliesCount 由 notifier 评论 Create/Delete 钩子
 *   维护（+1/−1 封底 0），本迁移回填存量=按 postId=legacyId 统计 comments 行数
 *   （生产发版即真值，非演示估算）。
 * 索引 idx_posts_repliesCount：批次11 热帖排序（-repliesCount）预铺，先建后用。
 * lastReplyTime 空值回填：该帖最新评论 time（无评论回落帖子 time——posts 无 created
 *   autodate 列，发文时间即 time 列）；否则 HomeTabs 字符串排序下老帖永沉底，
 *   「最新回复」排序名存实亡（批次9 调研结论）。已有非空值不覆盖（重跑幂等）。
 * 数值零值语义：NumberField 无 default 选项，缺省读回 0（getInt 零值），
 *   与 likes/views 同款——"默认0" 由零值语义承担，注释留痕。
 * 钩子边界（探针实证 2026-10-20）：回填 app.save(posts) 只走 After 系（现无注册者）
 *   不走 Request 系 → moderation 的 posts UpdateRequest 不会拦截/回滚回填。
 * 幂等：fieldNames 判重 + 索引 marker 判重 + 计数按现值重算覆盖。
 * down：删索引删列（计数丢弃，回退后互动条回落内嵌数组长度=批次9 前语义）。
 */

const INDEX_MARKER = "idx_posts_repliesCount";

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
  const col = app.findCollectionByNameOrId("posts");

  // 1) repliesCount 列（幂等）
  const names = col.fields.fieldNames();
  if (names.indexOf("repliesCount") === -1) {
    col.fields.add(new NumberField({ name: "repliesCount", onlyInt: true }));
  }

  // 2) 热帖排序索引预铺（批次11 消费）
  const idx = readIndexes(col);
  if (!hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.concat([
      "CREATE INDEX `" + INDEX_MARKER + "` ON `posts` (`repliesCount`)",
    ]);
  }
  app.save(col);

  // 3) 存量回填：单遍 comments 聚合 postId → {count, latest}，再遍 posts 写回
  //    （遍历范式同 1792700800：findAllRecords 不吃 filter 串）
  const comments = app.findAllRecords("comments");
  const agg = {};
  for (const c of comments) {
    if (!c) continue;
    const pid = c.getString("postId");
    if (!pid) continue;
    if (!agg[pid]) agg[pid] = { count: 0, latest: "" };
    agg[pid].count++;
    const t = c.getString("time") || "";
    if (t > agg[pid].latest) agg[pid].latest = t; // ISO 串字典序=时间序
  }
  const posts = app.findAllRecords("posts");
  let touched = 0;
  for (const p of posts) {
    if (!p) continue;
    const a = agg[p.getString("legacyId")] || null;
    const count = a ? a.count : 0;
    let changed = false;
    if (p.getInt("repliesCount") !== count) {
      p.set("repliesCount", count);
      changed = true;
    }
    if (!p.getString("lastReplyTime")) {
      const fallback = a && a.latest ? a.latest : p.getString("time");
      if (fallback) {
        p.set("lastReplyTime", fallback);
        changed = true;
      }
    }
    if (changed) {
      app.save(p);
      touched++;
    }
  }
  console.log("[migrate posts_replies_count] 回填 " + touched + "/" + posts.length + " 帖（评论行 " + comments.length + "）");
}, (app) => {
  const col = app.findCollectionByNameOrId("posts");
  const idx = readIndexes(col);
  if (hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.filter((sql) => sql.indexOf(INDEX_MARKER) === -1);
  }
  col.fields.removeByName("repliesCount");
  app.save(col);
});
