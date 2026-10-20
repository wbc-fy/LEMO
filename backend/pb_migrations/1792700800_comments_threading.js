/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次9①：comments 楼层化（贴吧对齐）——parentId/replyToHandle/authorHandle 三列
 *   + parentId 索引。
 *
 * 语义（批次9 规格）：
 *   - parentId：楼中楼的父楼层标识，存**父楼层的 legacyId**（与 comments.postId 存
 *     帖子 legacyId 同款约定，不存 PB 行 id——legacyId 是前端稳定键）；空串=顶层楼层；
 *   - replyToHandle：楼中楼内被回复者 handle（"回复 @x：" 前缀用）；与楼层作者相同
 *     时 UI 省略前缀；空串=直接回复楼层；
 *   - authorHandle：评论作者 handle 快照（作者名链接 /u/[handle] 用；快照而非实时查
 *     = 列表渲染零额外查询，改名联动由批次10 overlayAuthors 在读时覆盖）；
 *   - 嵌套保持一层：回复楼中楼内子回复时 parentId 仍填楼层 legacyId，replyToHandle
 *     填子回复作者（贴吧 web 楼中楼同款扁平语义）。
 *
 * 存量回填：authorHandle 按 authorId 查 users 行补写（查无静默跳过——seed 哨兵评论
 *   authorId="seed"、已删用户无行，UI 端无 handle 则名字不链）；parentId/replyToHandle
 *   存量全空串=全顶层楼层，无需回填（老评论即老楼层，楼层号按 created 升序现算）。
 * 幂等：fieldNames 判重（范式同 1792528001）+ 索引 marker 判重。
 * down：删索引删三列（已写入的楼层关系随列丢弃——回退即回扁平评论）。
 */

const INDEX_MARKER = "idx_comments_parentId";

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
  const col = app.findCollectionByNameOrId("comments");

  // 1) 三列（幂等：已有则跳过）
  const names = col.fields.fieldNames();
  if (names.indexOf("parentId") === -1) {
    col.fields.add(new TextField({ name: "parentId" }));
  }
  if (names.indexOf("replyToHandle") === -1) {
    col.fields.add(new TextField({ name: "replyToHandle" }));
  }
  if (names.indexOf("authorHandle") === -1) {
    col.fields.add(new TextField({ name: "authorHandle" }));
  }

  // 2) 楼中楼查询索引（删楼层级联子行、详情页分组都按 parentId 扫）
  const idx = readIndexes(col);
  if (!hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.concat([
      "CREATE INDEX `" + INDEX_MARKER + "` ON `comments` (`parentId`)",
    ]);
  }
  app.save(col);

  // 3) authorHandle 存量回填（遍历——探针实证 findAllRecords 不吃 filter 串，
  //    只吃 dbx 表达式，JSVM 层最省事的过滤就是遍历，counters 头注释同款）
  const rows = app.findAllRecords("comments");
  let filled = 0;
  for (const r of rows) {
    if (!r) continue;
    if (r.getString("authorHandle")) continue; // 已有值不覆盖（重跑幂等）
    const authorId = r.getString("authorId");
    if (!authorId) continue;
    let user = null;
    try {
      user = app.findRecordById("users", authorId);
    } catch (err) {
      user = null; // seed 哨兵/已删用户：留空串，UI 端名字不链
    }
    if (!user) continue;
    const handle = user.getString("handle");
    if (!handle) continue;
    r.set("authorHandle", handle);
    app.save(r);
    filled++;
  }
  console.log("[migrate comments_threading] authorHandle 回填 " + filled + "/" + rows.length);
}, (app) => {
  const col = app.findCollectionByNameOrId("comments");
  const idx = readIndexes(col);
  if (hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.filter((sql) => sql.indexOf(INDEX_MARKER) === -1);
  }
  // removeByName 对不存在字段 do-nothing，天然安全（范式同 1792343518 down）
  col.fields.removeByName("parentId");
  col.fields.removeByName("replyToHandle");
  col.fields.removeByName("authorHandle");
  app.save(col);
});
