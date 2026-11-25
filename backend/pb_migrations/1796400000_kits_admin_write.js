/// <reference path="../pb_data/types.d.ts" />
/**
 * 运营内容编辑批①：kits 写规则开闸 isAdmin（/admin「内容」页签机体录入/编辑）。
 * 建表 1793600000 头注释「录入界面在 M1」——M1 落的是设计师自助（mod_parts），
 * 运营侧录入界面本批补齐；kits 只存事实字段（零 3D 文件），开闸面仅 isAdmin。
 * 读规则保持公开不动；mod_parts 已有 isAdmin 兜底分支（1793770001）不重复开。
 * 防越权兜底：非管理员 create→400、record 级 update/delete→404（红线10 语义）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("kits");
  } catch (e) {
    return; // 集合不存在（本条只在 1793600000 之后应用）
  }
  collection.createRule = "@request.auth.isAdmin = true";
  collection.updateRule = "@request.auth.isAdmin = true";
  collection.deleteRule = "@request.auth.isAdmin = true";
  app.save(collection);
}, (app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("kits");
  } catch (e) {
    return;
  }
  collection.createRule = null;
  collection.updateRule = null;
  collection.deleteRule = null;
  app.save(collection);
});