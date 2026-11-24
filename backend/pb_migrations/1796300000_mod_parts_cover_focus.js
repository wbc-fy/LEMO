/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-24 改件首图取景：mod_parts 加 coverFocus（json，选填）。
 *   形状 [x%, y%]（0-100 二元组），与 posts cover.focus 同款（schemas.ts 有 zod 镜像，
 *   坏值 .catch(undefined) 回落居中）；消费端 Cover objectPosition。
 *   为什么 json 列：一件改件只有一个首图焦点（一对一），placement 同款先例；
 *   写规则本来就是本人——规则管谁能写，消费端管写得多离谱。
 *   选填 + 空默认：存量行无 coverFocus = 居中取景旧形态。
 *   幂等：字段已在即跳过（只增不改不删）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return;
  }
  if (collection.fields.getByName("coverFocus")) return;
  collection.fields.add(new JSONField({ name: "coverFocus" }));
  app.save(collection);
});