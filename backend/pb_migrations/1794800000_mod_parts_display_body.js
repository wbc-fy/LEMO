/// <reference path="../pb_data/types.d.ts" />
/**
 * M2-后（2026-11-13 王睿拍）：展示形体取代 M1-g 通用支架。
 *   「支架作用基本为 0」→ 改件按设计师选的形体参照展示：机甲人型 / 人型（机娘）/ 载具 / 无。
 *   形体几何在前端程序化生成（displayBodies.tsx，零资产管线），这里只存**选择**。
 *   老行留空串 = 无形体（与 none 同语义），不做回填——存量零行（生产尚无投稿），回填无对象。
 *   幂等：字段已存在即跳过（与 1794300800 同款守卫）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return; // 集合不存在（本条只在 1793600000 之后应用）
  }

  let has = true;
  try {
    has = Boolean(collection.fields.getByName("displayBody"));
  } catch (e) {
    has = false;
  }
  if (!has) {
    collection.fields.add(
      new SelectField({
        name: "displayBody",
        values: ["mech", "human", "vehicle", "none"],
        maxSelect: 1,
      })
    );
  }

  app.save(collection);
});
