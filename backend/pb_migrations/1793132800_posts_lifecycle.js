/// <reference path="../pb_data/types.d.ts" />
/**
 * 帖子生命周期状态机 —— posts + status / removedAt / modNote + 读规则收窄 + 存量回填
 *
 * 语义（2026-10-23 用户四项定调）：
 *   - published  公开；**唯一进公开列表的状态**
 *   - removed    管理员移入回收站；removedAt 记时，30 天后 lifecycle.pb.js 的 cron 硬删
 *   - draft      管理员退回给作者的草稿（作者可改、可重新发布）
 *   - pending    作者从草稿重新发布后的待审态（管理员放行才回 published）
 *   - modNote    处置原因；退回 / 移入回收站**必填**（前端闸门 + 通知正文引用）
 *   作者自删保持硬删、不进回收站（deleteRule 不动）；管理员「移入回收站」是 UPDATE 而非
 *   DELETE，故本迁移不需要动 deleteRule。评论/点赞一律保留，帖子回到 published 即原样恢复。
 *
 * ⚠️ 读规则收窄是本迁移唯一的破坏性动作：list/view 由 ""（全公开）改成「published 或 本人
 *   或 管理员」。SelectField 缺省读回**空串**，存量行若不回填 status 就一律不匹配
 *   `status = 'published'` → **全站帖子瞬间对所有人不可见**。因此执行顺序刻意排成：
 *     ① 加列 + 索引并 save（此时规则仍是 ""，公开可见性不变）
 *     ② raw SQL 回填存量为 published
 *     ③ 自检仍有空 status 行 → **抛错中止**（宁可迁移失败，不可静默上线一个空站）
 *     ④ 才收窄 list/view 规则并 save
 *   任何一步中断，最坏状态都是「列已加、规则仍公开」= 良性；反之先收窄后回填则会瞬间空站。
 *
 * 规则里的 `authorId != ''` 守卫：posts.authorId 是 text，空串行不得与游客的空 auth id 撞上
 *   （1792614401 comments deleteRule 同款空串前缀守卫）。&& 优先级高于 ||，本人分支仍加括号求清晰。
 *
 * 幂等：fieldNames 判重（1792873600 范式）+ 索引 marker 判重 + 规则等值跳过 + 回填只动空值行。
 * down：规则还原 ""（1792229127 L291/L296 原文）→ 删索引 → 删三列。**注意 down 会让
 *   removed/draft/pending 行重新公开可见**，回退前应先人工处置回收站内容。
 */

const INDEX_MARKER = "idx_posts_status";
const ADMIN = "@request.auth.isAdmin = true";
const NEW_READ =
  "status = 'published' || (authorId != '' && authorId = @request.auth.id) || " + ADMIN;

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

  // ① 三列 + status 过滤索引（公开列表恒带 status='published'，先建后用）
  const names = col.fields.fieldNames();
  if (names.indexOf("status") === -1) {
    col.fields.add(
      new SelectField({
        name: "status",
        maxSelect: 1,
        values: ["published", "removed", "draft", "pending"],
      })
    );
  }
  if (names.indexOf("removedAt") === -1) {
    col.fields.add(new DateField({ name: "removedAt" }));
  }
  if (names.indexOf("modNote") === -1) {
    col.fields.add(new TextField({ name: "modNote" }));
  }
  const idx = readIndexes(col);
  if (!hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.concat(["CREATE INDEX `" + INDEX_MARKER + "` ON `posts` (`status`)"]);
  }
  app.save(col); // 必须先落列，② 的 raw SQL 才认得 status 列

  // ② 回填存量行（只动空值行 → 重跑幂等，不会把已处置的帖子拽回公开）
  app.db()
    .newQuery(
      "UPDATE `posts` SET `status` = 'published' WHERE `status` IS NULL OR `status` = ''"
    )
    .execute();

  // ③ 自检：仍有空 status 行 = 回填没生效，**必须中止**——否则 ④ 收窄规则后这些行
  //    对所有人不可见。抛错让迁移失败远优于静默上线一个空站。
  const orphan = app.findRecordsByFilter("posts", "status = ''", "", 1, 0);
  if (orphan && orphan.length > 0) {
    throw new Error(
      "[migrate posts_lifecycle] 回填后仍有 status 空行，中止以防全站帖子不可见"
    );
  }

  // ④ 收窄读规则（重新取集合，避免复用已 save 过的实例；等值跳过幂等）
  const col2 = app.findCollectionByNameOrId("posts");
  if (col2.listRule !== NEW_READ) col2.listRule = NEW_READ;
  if (col2.viewRule !== NEW_READ) col2.viewRule = NEW_READ;
  app.save(col2);

  console.log(
    "[migrate posts_lifecycle] status/removedAt/modNote 就绪 + idx_posts_status + 存量回填 published（自检 0 空行）+ list/view 规则收窄"
  );
}, (app) => {
  const col = app.findCollectionByNameOrId("posts");
  col.listRule = ""; // 1792229127 L291
  col.viewRule = ""; // 1792229127 L296
  const idx = readIndexes(col);
  if (hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.filter((sql) => sql.indexOf(INDEX_MARKER) === -1);
  }
  col.fields.removeByName("status");
  col.fields.removeByName("removedAt");
  col.fields.removeByName("modNote");
  app.save(col);
});
