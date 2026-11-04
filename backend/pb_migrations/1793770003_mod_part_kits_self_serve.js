/// <reference path="../pb_data/types.d.ts" />
/**
 * M1-e 适配机体链接表开写（配合 pb_hooks/modparts.pb.js 职责三）
 *
 * 为什么必须动这张表：决策 12「适配机体 = 设计师从索引自选」是设计师侧字段，而
 * 1793600000 建表时 `mod_part_kits` 的规则是 createRule=null（仅超管）——那是
 * 「M0 数据由运营手工灌入」时代的设定。上传表单要写这行，规则就得放开。
 *
 * ⚠ 这张表**没有 authorId 列**（只有 partId/kitId），所以"谁能写"不能像 mod_parts
 *   那样用一行规则解决：规则只能放到"任意登录用户"，**归属判定必须由服务端查父行**
 *   （partId 指向的 mod_parts 是不是你的）。缺这一层，任何登录用户都能往别人的改件上
 *   挂机体链接、或把别人的链接改到自己名下——与 1793770001 + modparts.pb.js 同一条
 *   教义：**规则决定谁能写，不决定他写的是谁的东西**。
 *
 * 不加新索引：唯一索引 `idx_mod_part_kits_part_kit (partId, kitId)` 的 leading 列
 * 就是 partId，"按改件取适配机体"这条主查询已经覆盖。
 */

migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_part_kits");
  } catch (e) {
    return;
  }
  collection.createRule = "@request.auth.id != ''";
  collection.updateRule = "@request.auth.id != ''";
  collection.deleteRule = "@request.auth.id != ''";
  // 读保持公开（"" = 所有人）：条目页要反显适配机体
  app.save(collection);
}, (app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_part_kits");
  } catch (e) {
    return;
  }
  collection.createRule = null;
  collection.updateRule = null;
  collection.deleteRule = null;
  app.save(collection);
});
