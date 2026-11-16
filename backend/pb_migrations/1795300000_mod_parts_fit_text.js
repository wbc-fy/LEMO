/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-16 王睿令：适配机体改设计师自填 → mod_parts 加 fitText（text，公开读）。
 *   上传表单自由填写（多个用、分隔），详情页渲染成小标签；旧行无此字段时
 *   消费端回落 mod_part_kits 链接表拼出的机体名（只读兼容，不写回）。
 *   幂等：字段已在即跳过（只增不改不删）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return;
  }
  if (collection.fields.getByName("fitText")) return;
  collection.fields.add(new TextField({ name: "fitText", type: "text", max: 120 }));
  app.save(collection);
});