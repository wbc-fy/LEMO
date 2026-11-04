/// <reference path="../pb_data/types.d.ts" />
/**
 * M0-d 改件门类字段（2026-11-03 王睿令：改件在预拼装里是与品牌并列的独立模块，
 * 改件下也要有和品牌一样的分类——高达/机甲、手办/雕像、军事、汽车、原创，
 * 不再按具体机体分档）。
 *   - 新增 category（select 单值，选填：存量行不强制回填，未标行只进「全部」）
 *   - 枚举值与前端 src/lib/config.ts buildConfig.categories 两处同步（迁移只增不改）
 *   - 加索引：列表页按门类筛选是主查询路径
 * serve 启动时自动执行（PocketBase 按文件名时间戳顺序应用 pb_migrations）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return; // 集合不存在（本条只在 1793600000 之后应用）
  }

  let hasCategory = true;
  try {
    hasCategory = Boolean(collection.fields.getByName("category"));
  } catch (e) {
    hasCategory = false;
  }
  if (!hasCategory) {
    collection.fields.add(
      new SelectField({
        name: "category",
        maxSelect: 1,
        values: ["高达/机甲", "手办/雕像", "军事", "汽车", "原创"],
      })
    );
  }

  /* 列表页按门类筛选是主查询路径 → 补索引。
     ⚠ collection.indexes 是活视图代理，push 不生效，必须整体赋回普通数组
     （先例 1792343520_add_business_indexes.js 同款写法） */
  const marker = "idx_mod_parts_category";
  const idx = [];
  for (let i = 0; i < collection.indexes.length; i++) idx.push(String(collection.indexes[i]));
  if (idx.join("\n").indexOf(marker) === -1) {
    idx.push("CREATE INDEX `" + marker + "` ON `mod_parts` (`category`)");
    collection.indexes = idx;
  }

  app.save(collection);
}, (app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return;
  }
  const marker = "idx_mod_parts_category";
  const idx = [];
  for (let i = 0; i < collection.indexes.length; i++) {
    const s = String(collection.indexes[i]);
    if (s.indexOf(marker) === -1) idx.push(s);
  }
  collection.indexes = idx;
  try {
    collection.fields.getByName("category");
    collection.fields.removeByName("category");
  } catch (e) {
    /* 字段本就不存在：幂等回滚 */
  }
  app.save(collection);
});
