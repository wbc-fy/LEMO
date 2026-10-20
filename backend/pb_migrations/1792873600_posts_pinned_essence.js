/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次11①：论坛列表贴吧化 —— posts + pinned（置顶）/ essence（加精）+ 排序索引
 *   + updateRule 放宽给管理员（/admin 内容巡查的置顶/加精开关依赖）。
 *
 * 语义（批次11 规格）：
 *   - pinned：管理员置顶，列表排序 `-pinned,-lastReplyTime` 恒排最前（服务端排序，
 *     热帖/最新两序同款前缀）；BoolField 无默认值机制，缺省读回 false（零值语义，
 *     与 repliesCount 同款注释留痕）；
 *   - essence：管理员加精（[精] 徽章），纯展示标记不参与排序；
 *   - featured 已被广场精选占用（批次5①），论坛语义另立两列不复用；
 *   - idx_posts_pinned：置顶过滤/排序索引（先建后用，idx_posts_repliesCount 同款纪律）。
 *
 * updateRule 放宽：`authorId = @request.auth.id` → `... || @request.auth.isAdmin = true`
 *   （ADMIN 片段跨字段语法 = 1792614401 探针实证；&& 优先级高于 || → 本人分支无需括号，
 *   与 1792614401 users updateRule 同款写法）。批次7 有意未动 posts update（最小授权），
 *   批次11 因置顶/加精必须放宽。**放宽引入的越权面由 moderation.pb.js posts 分支
 *   改值续行回滚兜底**（R6：非超管非管理员 PATCH 一律回滚 pinned/essence/likes/views/
 *   repliesCount 五字段——顺带堵上存量的作者直 PATCH 计数洞；提权探针必跑，红线5 同款）。
 *
 * 幂等：fieldNames 判重（1792700800 范式）+ 索引 marker 判重 + updateRule 等值跳过。
 * down：updateRule 还原 1792343522 L48 原文 → 删索引 → 删两列（置顶/加精标记丢弃，
 *   回退后列表回到批次10 语义）。
 */

const INDEX_MARKER = "idx_posts_pinned";
const ADMIN = "@request.auth.isAdmin = true";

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

  // 1) pinned / essence 两列（幂等）
  const names = col.fields.fieldNames();
  if (names.indexOf("pinned") === -1) {
    col.fields.add(new BoolField({ name: "pinned" }));
  }
  if (names.indexOf("essence") === -1) {
    col.fields.add(new BoolField({ name: "essence" }));
  }

  // 2) 置顶排序索引（列表 `-pinned,...` 消费）
  const idx = readIndexes(col);
  if (!hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.concat([
      "CREATE INDEX `" + INDEX_MARKER + "` ON `posts` (`pinned`)",
    ]);
  }

  // 3) updateRule 放宽（管理员可 PATCH 任意帖 = 置顶/加精通道；等值跳过幂等）
  const NEW_UPDATE = "authorId = @request.auth.id || " + ADMIN;
  if (col.updateRule !== NEW_UPDATE) {
    col.updateRule = NEW_UPDATE;
  }
  app.save(col);
  console.log("[migrate posts_pinned_essence] pinned/essence 就绪 + idx_posts_pinned + updateRule 放宽（moderation 回滚兜底）");
}, (app) => {
  const col = app.findCollectionByNameOrId("posts");
  col.updateRule = "authorId = @request.auth.id"; // 1792343522 L48
  const idx = readIndexes(col);
  if (hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.filter((sql) => sql.indexOf(INDEX_MARKER) === -1);
  }
  col.fields.removeByName("pinned");
  col.fields.removeByName("essence");
  app.save(col);
});
