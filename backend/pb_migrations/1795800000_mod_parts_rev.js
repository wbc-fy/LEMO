/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-22 ROADMAP 批 1 B1：mod_parts 加 rev（number，并发保存条件更新）。
 *   钩子（modparts.pb.js update）自增 rev；客户端续编时回传读到的 rev，
 *   与 DB 原值不符 = 另一窗口先保存 → 400 提示刷新。旧行无值兜 0 仍可编辑；
 *   旧前端不带 rev 的 PATCH（状态切换/补图）record 保持原值自然通过。
 *   幂等：字段已在即跳过（只增不改不删）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return;
  }
  if (collection.fields.getByName("rev")) return;
  collection.fields.add(new NumberField({ name: "rev", type: "number", onlyInt: true, min: 0 }));
  app.save(collection);
});