/// <reference path="../pb_data/types.d.ts" />
// 复用原 photo，PocketBase 自动把单文件值转换成数组。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const photo = kits.fields.getByName("photo");
  photo.maxSelect = 9;
  photo.thumbs = ["640x0","1080x0"];
  app.save(kits);
}, (app) => {
  if (app.findRecordsByFilter("kits", "photo:length > 1", "", 1, 0).length)
    throw new Error("请先归档多图产品");
  const kits = app.findCollectionByNameOrId("kits");
  const photo = kits.fields.getByName("photo");
  photo.maxSelect = 1;
  photo.thumbs = ["640x0"];
  app.save(kits);
});
