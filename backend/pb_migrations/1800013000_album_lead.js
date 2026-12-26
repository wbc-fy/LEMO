/// <reference path="../pb_data/types.d.ts" />
// 首图集只保存照片在原图集中的索引和排序，不复制文件或私密链接。
migrate(app => {
  const albums = app.findCollectionByNameOrId("owned_albums");
  albums.fields.add(new TextField({name:"title", max:40}));
  albums.fields.add(new TextField({name:"lead", max:80}));
  app.save(albums);
}, app => {
  const albums = app.findCollectionByNameOrId("owned_albums");
  albums.fields.removeByName("title");
  albums.fields.removeByName("lead");
  app.save(albums);
});
