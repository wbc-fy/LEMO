/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次4②：notifications 私有化——加接收者 ownerId 列并收紧全部规则。
 *
 * 背景：notifications 是批次2 权限收紧时的显式豁免（无 ownerId 列，全局演示通知，
 * 见 1792343522 注释"服务端按用户生成属批次4"）。本批兑现：通知由 pb_hooks
 * （notifier.pb.js）按事件服务端生成，ownerId = 接收者用户 id。
 *
 * 规则变化（原值见 1792229127_created_notifications.js）：
 *   - list/view："" → "ownerId = @request.auth.id"（只能看自己的通知；匿名 401/403，
 *     前端 getNotifications 仅客户端登录后调用）
 *   - create/update/delete："@request.auth.id != ''" → null（仅超管）。
 *     为什么全收：通知是服务端事实，任何客户端直写都是伪造（旧 create 规则下
 *     任意登录用户可给任何人造通知）。pb_hooks 用 $app.save 直写库，不经 API
 *     规则，服务端生成不受影响。
 * 存量无主行（历史演示数据 ownerId=""）：收紧后对所有用户不可见，无需清理（留库无害）。
 * 索引：ownerId 单列（通知页按接收者过滤，realtime filter 同键）。
 * 幂等：字段/索引/规则逐项判重，重复跑安全。
 * down：还原原规则 + 移除 ownerId 列与索引（存量行本就不属于任何人，无需还原数据）。
 */

const RULE_OWNER = "ownerId = @request.auth.id";
const LEGACY_WRITE_RULE = "@request.auth.id != ''";
const IDX_MARKER = "idx_notifications_ownerId";

function readIndexes(collection) {
  const arr = [];
  for (let i = 0; i < collection.indexes.length; i++) arr.push(String(collection.indexes[i]));
  return arr;
}

migrate((app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("notifications");
  } catch (e) {
    return; // 集合不存在：跳过（全新环境由建表迁移先行创建后本迁移再跑）
  }
  let changed = false;

  if (col.fields.fieldNames().indexOf("ownerId") === -1) {
    col.fields.add(new TextField({ name: "ownerId", required: false }));
    changed = true;
  }

  const idx = readIndexes(col);
  let hasIdx = false;
  for (let i = 0; i < idx.length; i++) {
    if (idx[i].indexOf(IDX_MARKER) !== -1) { hasIdx = true; break; }
  }
  if (!hasIdx) {
    idx.push("CREATE INDEX `" + IDX_MARKER + "` ON `notifications` (`ownerId`)");
    col.indexes = idx;
    changed = true;
  }

  if (col.listRule !== RULE_OWNER) { col.listRule = RULE_OWNER; changed = true; }
  if (col.viewRule !== RULE_OWNER) { col.viewRule = RULE_OWNER; changed = true; }
  if (col.createRule !== null) { col.createRule = null; changed = true; }
  if (col.updateRule !== null) { col.updateRule = null; changed = true; }
  if (col.deleteRule !== null) { col.deleteRule = null; changed = true; }

  if (changed) app.save(col);
}, (app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("notifications");
  } catch (e) {
    return;
  }
  col.indexes = readIndexes(col).filter((sql) => sql.indexOf(IDX_MARKER) === -1);
  if (col.fields.fieldNames().indexOf("ownerId") !== -1) {
    col.fields.removeByName("ownerId");
  }
  col.listRule = "";
  col.viewRule = "";
  col.createRule = LEGACY_WRITE_RULE;
  col.updateRule = LEGACY_WRITE_RULE;
  col.deleteRule = LEGACY_WRITE_RULE;
  app.save(col);
});
