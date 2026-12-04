/// <reference path="../pb_data/types.d.ts" />
/**
 * 指南 11「藏品分享详情」：`owned_models.craftNote` 公开制作说明。
 *
 * 为什么单开一列：现有 `note`（备注）与 `buildLog`（制作日志）已被
 * 1797800000_owned_model_private_fields 标为私密（只有本人/超管可读），
 * 而公开展品页需要一段作者愿意公开的制作说明。两者语义与可见性不同，
 * 不能为了展示把私密列放出来；本列不隐藏、公开可读。
 *
 * 选填、max 500 字（前端 zod 与 formSchemas 同长度）。
 * 幂等：fieldNames 判重；down：删列（已写文本随列删除，不保留备份）。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("owned_models");
  if (collection.fields.fieldNames().indexOf("craftNote") === -1) {
    collection.fields.add(
      new TextField({
        name: "craftNote",
        max: 500,
        required: false,
      })
    );
    app.save(collection);
  }
}, (app) => {
  const collection = app.findCollectionByNameOrId("owned_models");
  if (collection.fields.fieldNames().indexOf("craftNote") !== -1) {
    collection.fields.removeByName("craftNote");
    app.save(collection);
  }
});
