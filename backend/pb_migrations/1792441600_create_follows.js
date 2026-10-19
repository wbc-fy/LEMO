/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次4①：新集合 follows（关注关系，纯服务端实体）。
 *
 * 每行一条单向关注：ownerId 关注 targetId（用户行主键 id，非 handle）。
 * 无 legacyId 列——这是"每行 legacyId"约定的唯一豁免：关注关系没有离线/mock
 * 对应物（FollowButton 此前是纯占位 toast），不存在客户端稳定 ID 需求；
 * 服务端唯一索引即幂等真相源。
 *
 * 规则：
 *   - list/view 公开（""）：粉丝/关注列表是公开社交数据，且 /u/[handle] 的
 *     粉丝数走 RSC 服务端读取（无会话也必须能查）；
 *   - create/delete = ownerId = @request.auth.id：只能以自己身份关注/取关；
 *   - update = null（仅超管）：关注关系无"修改"语义，只有增删。
 * 索引：UNIQUE(ownerId,targetId) 服务端兜底防重复关注（新集合无存量，直接唯一；
 *   前端 toggleFollow 把唯一冲突当"已关注"幂等处理）；targetId 单列供粉丝列表反查。
 * autodate：最小建表范式不会自动补 created/updated（LESSONS §八-1），显式加，
 *   否则前端 sort=created 400 → 静默回落 mock。
 * down：删除整个集合（同 comments 模板）。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("follows");
    return; // 已存在：幂等跳过
  } catch (e) { /* 不存在 → 创建 */ }

  const collection = new Collection({
    type: "base",
    name: "follows",
    listRule: "",
    viewRule: "",
    createRule: "ownerId = @request.auth.id",
    updateRule: null, // 仅超管
    deleteRule: "ownerId = @request.auth.id",
    fields: [
      { name: "ownerId", type: "text", required: true },
      { name: "targetId", type: "text", required: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX `idx_follows_owner_target` ON `follows` (`ownerId`,`targetId`)",
      "CREATE INDEX `idx_follows_target` ON `follows` (`targetId`)",
    ],
  });
  collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  return app.save(collection);
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("follows");
    return app.delete(collection);
  } catch (e) { /* 已不存在 */ }
});
