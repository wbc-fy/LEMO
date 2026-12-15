/// <reference path="../pb_data/types.d.ts" />
// 外部图源页只用于跳转，和 photo 文件分开保存。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  kits.fields.add(new TextField({name:"photoCredit", max:60}));
  kits.fields.add(new TextField({name:"photoSourceUrl", max:500, pattern:"^https://"}));
  app.save(kits);
}, (app) => {
  if (app.findRecordsByFilter("kits", "photoCredit != '' || photoSourceUrl != ''", "", 1, 0).length) {
    throw new Error("请先归档图片署名与来源页");
  }
  const kits = app.findCollectionByNameOrId("kits");
  kits.fields.removeByName("photoSourceUrl");
  kits.fields.removeByName("photoCredit");
  app.save(kits);
});
