/// <reference path="../pb_data/types.d.ts" />
/**
 * 根治：给所有 base 集合补 PB 标准的 created/updated autodate 字段。
 *
 * 坑（潜在系统级降级）：最小 Collection 范式（new Collection({fields:[{name,type}]}））
 *   与 setup.mjs REST 建集合都【不会】自动补 created/updated。于是任何
 *   sort=created / -created / -updated 的列表请求都返回 400（"Something went wrong"），
 *   api 层 listRows 抛错被 catch → 静默回落 mock。后果：getPosts/getPostsByAuthor
 *   （sort -created）远程用户帖从未真正并入列表、migrateAndPull（sort -updated）拉取失效，
 *   长期未被发现（mock 内容垫底掩盖了降级）。
 *
 * 修复：8 个 base 集合补 created(onCreate) / updated(onCreate+onUpdate) autodate 字段。
 *   幂等——先用 fields.fieldNames() 判断是否已存在，存在则跳过（重复跑/部分集合已有都安全）。
 *   users 是 auth 集合（PB 自动带 created/updated），不在此列。
 * 影响：API 响应新增 created/updated 两列；前端 zod schema 默认剥离未知键（非 strict），
 *   零破坏。存量行 created/updated 为空（零日期），排序不再 400，次序对演示可接受；
 *   新写入行由 PB 自动盖时间戳。
 * down：移除这两列（还原）。
 */
const BASE_COLLECTIONS = [
  "posts",
  "owned_models",
  "virtual_collectibles",
  "collection_sets",
  "build_sessions",
  "user_interactions",
  "notifications",
  "comments",
];

migrate((app) => {
  for (const name of BASE_COLLECTIONS) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue; // 集合不存在 → 跳过
    }
    const names = col.fields.fieldNames();
    let changed = false;
    if (names.indexOf("created") === -1) {
      col.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
      changed = true;
    }
    if (names.indexOf("updated") === -1) {
      col.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
      changed = true;
    }
    if (changed) app.save(col);
  }
}, (app) => {
  for (const name of BASE_COLLECTIONS) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue;
    }
    const names = col.fields.fieldNames();
    let changed = false;
    if (names.indexOf("created") !== -1) {
      col.fields.removeByName("created");
      changed = true;
    }
    if (names.indexOf("updated") !== -1) {
      col.fields.removeByName("updated");
      changed = true;
    }
    if (changed) app.save(col);
  }
});
