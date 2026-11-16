/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-15 王睿令「改件品牌加机娘分区，全网站相关逻辑加上相关分类」：
 *   mod_parts.category select 值表补 "机娘"（与前端 config.buildConfig.categories 同步）。
 *   建表迁移 1793686400 值表只有 高达/机甲/手办/雕像/军事/汽车/原创；写入端（上传表单
 *   品类 chip 派生自 config）加了机娘而值表不加 = PATCH/CREATE 被 PB 判 400 的潜雷
 *   （LESSONS §八 select 值表纪律），故同批带幂等 ensure 迁移。
 *   幂等：值已在表里即跳过（与 1794900000 同款 append 守卫）。只增不改不删。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return; // 集合不存在（本条只在 1793686400 之后应用）
  }

  const field = collection.fields.getByName("category");
  if (!field) return;
  const values = field.values || [];
  if (values.indexOf("机娘") === -1) {
    values.push("机娘");
    field.values = values;
    app.save(collection);
  }
});