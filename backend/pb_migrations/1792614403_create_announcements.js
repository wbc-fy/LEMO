/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次7④：announcements 集合（全站公告，管理员在 /admin 发布，首页顶部横幅展示）。
 *
 * 展示：首页 RSC 匿名读最新一条 pinned=true 公告 → 客户端 <AnnouncementBanner>
 *   渲染为可关闭横幅（关闭记忆 localStorage）。正文纯文本（body text，不引富文本编辑器）。
 *
 * 规则：list/view 公开（"" → 首页匿名可读）；create/update/delete 仅管理员
 *   （@request.auth.isAdmin = true，跨字段语法依据见 1792614401 头注释，探针实证）。
 *
 * 建表范式照 1792441600_create_follows.js：先 findCollectionByNameOrId 判存在（幂等）；
 *   构造器 fields **只认普通对象**（LESSONS §八.11：字段类实例被静默丢弃）；
 *   created/updated autodate **必须显式 add**（最小建表不自动补，LESSONS §八.1）。
 * down：findCollectionByNameOrId → app.delete。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("announcements");
    return; // 已存在：幂等跳过
  } catch (e) { /* 不存在 → 创建 */ }

  const ADMIN = "@request.auth.isAdmin = true";
  const collection = new Collection({
    type: "base",
    name: "announcements",
    listRule: "",       // 公开：首页 RSC 匿名读
    viewRule: "",
    createRule: ADMIN,  // 仅管理员
    updateRule: ADMIN,
    deleteRule: ADMIN,
    fields: [
      { name: "title", type: "text", required: true },
      { name: "body", type: "text" },        // 纯文本正文（选填，可只发标题）
      { name: "pinned", type: "bool" },      // 首页横幅只显最新 pinned=true
    ],
    indexes: [
      "CREATE INDEX `idx_announcements_pinned` ON `announcements` (`pinned`)",
    ],
  });

  collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));

  return app.save(collection);
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("announcements");
    return app.delete(collection);
  } catch (e) { /* 已不存在 */ }
});
