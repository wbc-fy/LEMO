/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次3：独立评论集合 comments（帖子详情评论区解禁）。
 * 为什么独立成集合：原评论内嵌 posts.comments JSON，无法单独增删改、无法做作者级
 *   权限隔离、写入要整帖 PATCH（并发覆盖风险）。独立集合后每条评论一行，
 *   按 postId 查询、按 authorId 隔离改删。
 * 字段：legacyId（前端稳定 id）/ postId（所属帖）/ authorId（作者，隔离键）/
 *   authorName / authorAvatar(json，CoverStyle) / text / time。
 * 规则：读公开（评论本就公开）；create=任意登录用户；update/delete=仅作者本人
 *   （authorId=@request.auth.id，与批次2 业务隔离一致；PB 记录级拒绝返回 404）。
 * 索引：postId（详情页按帖查评论）/ legacyId（前端 id 映射）/ authorId（作者维度）。
 * down：删除整个集合。
 */
migrate((app) => {
  const collection = new Collection({
    type: "base",
    name: "comments",
    listRule: "",
    viewRule: "",
    createRule: "@request.auth.id != ''",
    updateRule: "authorId = @request.auth.id",
    deleteRule: "authorId = @request.auth.id",
    fields: [
      { name: "legacyId", type: "text" },
      { name: "postId", type: "text", required: true },
      { name: "authorId", type: "text", required: true },
      { name: "authorName", type: "text" },
      { name: "authorAvatar", type: "json" },
      { name: "text", type: "text", required: true },
      { name: "time", type: "text" },
    ],
    indexes: [
      "CREATE INDEX `idx_comments_postId` ON `comments` (`postId`)",
      "CREATE INDEX `idx_comments_legacyId` ON `comments` (`legacyId`)",
      "CREATE INDEX `idx_comments_authorId` ON `comments` (`authorId`)",
    ],
  });
  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("comments");
  return app.delete(collection);
});
