/// <reference path="../pb_data/types.d.ts" />
// 空值兼容旧条目的作者店铺；none 表示作者主动关闭，其他值是自己店铺的行 ID。
migrate((app) => {
  const parts = app.findCollectionByNameOrId("mod_parts");
  if (!parts.fields.getByName("shopSelection")) {
    parts.fields.add(new TextField({ name: "shopSelection", max: 15 }));
    app.save(parts);
  }
});
