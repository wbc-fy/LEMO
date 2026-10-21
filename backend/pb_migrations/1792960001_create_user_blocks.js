/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次12②：新集合 user_blocks（用户拉黑关系，纯服务端实体）。
 *
 * 每行一条单向拉黑：blockerId 拉黑了 blockedId（users 行主键 id）。
 * 用户需求（原话）「要用户可互相拉黑，防止私信轰炸」——v1 拉黑只作用于
 *   私信链路（moderation.pb.js 职责三：CreateRequest×private_messages 双向校验），
 *   不级联取关、不扩评论区/广场（backlog）。
 * 无 legacyId（第四处豁免：无离线/mock 对应物）；无 updated autodate
 *   （updateRule=null，拉黑关系无"修改"语义，只有增删——follows 同款）。
 *
 * 规则（guest 空串守卫内嵌；follows/reports 先例）：
 *   - create = 登录 && blockerId=本人 && **blockerId != blockedId**（防自拉黑——
 *     跨字段比较亦属全仓规则新形状。**P-B1 探针已实证（2026-10-21）**：自拉黑
 *     拒绝、伪造 blockerId 拒绝、正常放行、重复拉黑 UNIQUE 冲突回
 *     validation_not_unique（前端 isUniqueConflict 幂等依据））；
 *   - list/view = 登录 && 仅本人发起的拉黑可见——**被拉黑方不可见谁拉黑了
 *     自己**（反枚举设计：被拉黑者查询得 200-空，无法探测；「被对方拉黑」态
 *     前端不预展示，由发送时 moderation 400 中文文案诚实告知）；
 *   - update = null（仅超管）；
 *   - delete = 登录 && 只能解除自己拉的黑。
 * 索引：UNIQUE(blockerId,blockedId) 服务端兜底防重复拉黑（并发/双击幂等，
 *   前端 isUniqueConflict 当"已拉黑"处理——toggleFollow 同款）；该复合索引
 *   同时覆盖 moderation 双向查询 filter 的两个析取支（blockerId 前缀命中）。
 * down：删除整个集合（拉黑关系丢弃，用户重新可互发——回退即解除全部拉黑）。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("user_blocks");
    return; // 已存在：幂等跳过
  } catch (e) { /* 不存在 → 创建 */ }

  const collection = new Collection({
    type: "base",
    name: "user_blocks",
    listRule: "@request.auth.id != '' && blockerId = @request.auth.id",
    viewRule: "@request.auth.id != '' && blockerId = @request.auth.id",
    createRule: "@request.auth.id != '' && blockerId = @request.auth.id && blockerId != blockedId",
    updateRule: null, // 仅超管（拉黑无修改语义）
    deleteRule: "@request.auth.id != '' && blockerId = @request.auth.id",
    fields: [
      { name: "blockerId", type: "text", required: true },
      { name: "blockedId", type: "text", required: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX `idx_ub_blocker_blocked` ON `user_blocks` (`blockerId`,`blockedId`)",
    ],
  });
  collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  return app.save(collection);
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("user_blocks");
    return app.delete(collection);
  } catch (e) { /* 已不存在 */ }
});
