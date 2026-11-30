/// <reference path="../pb_data/types.d.ts" />
/**
 * 评论互动（2026-11-30）：comment_reactions 集合 —— 点赞 + 表情回应。
 *
 * 为什么新集合而不是给 comments 加计数列：
 *   - 点赞/表情都要「本人只能操作自己那一条」，记录级权限隔离是 PB 的强项；
 *   - 计数由前端按 postId 拉一次聚合，避免 comments 计数列 + 钩子原子自增的第二套写路径；
 *   - 表情与点赞共用一张表：emoji="" 表示点赞，非空表示某个表情回应，
 *     UNIQUE(ownerId, commentId, emoji) 保证同一人对同一条评论的同一表情只存一行。
 *
 * 规则：
 *   - list/view 公开（点赞数/表情数要能被所有人看到，与 user_interactions 口径一致）；
 *   - create/delete = ownerId = @request.auth.id（只能以自己的身份点赞/取消）；
 *   - update = null：没有"修改"语义，只有增删。
 * 索引：postId（详情页一次拉全帖互动）、commentId（按评论聚合/清理）、
 *   UNIQUE(ownerId, commentId, emoji)（服务端兜底防重复点赞）。
 * autodate：显式补 created/updated（LESSONS §八.1：缺列则 sort=-created 400）。
 * down：删除整个集合。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("comment_reactions");
    return; // 已存在：幂等跳过
  } catch (e) {
    /* 不存在 → 创建 */
  }

  const collection = new Collection({
    type: "base",
    name: "comment_reactions",
    listRule: "",
    viewRule: "",
    createRule: "ownerId = @request.auth.id",
    updateRule: null, // 仅超管
    deleteRule: "ownerId = @request.auth.id",
    fields: [
      { name: "ownerId", type: "text", required: true },
      { name: "postId", type: "text", required: true },
      { name: "commentId", type: "text", required: true },
      // "" = 点赞；非空 = 表情（前端固定集合，服务端按文本存储）
      { name: "emoji", type: "text" },
    ],
    indexes: [
      "CREATE INDEX `idx_comment_reactions_postId` ON `comment_reactions` (`postId`)",
      "CREATE INDEX `idx_comment_reactions_commentId` ON `comment_reactions` (`commentId`)",
      "CREATE UNIQUE INDEX `idx_comment_reactions_unique` ON `comment_reactions` (`ownerId`,`commentId`,`emoji`)",
    ],
  });
  collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  return app.save(collection);
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("comment_reactions");
    return app.delete(collection);
  } catch (e) {
    /* 已不存在 */
  }
});
