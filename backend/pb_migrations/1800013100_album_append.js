/// <reference path="../pb_data/types.d.ts" />
// 允许柜主追加照片，禁止并发写入覆盖已保存的照片或更改顺序。
migrate(app => {
  const albums = app.findCollectionByNameOrId("owned_albums");
  albums.updateRule = '@request.auth.id != "" && ownerId = @request.auth.id && @request.auth.isBanned = false';
  app.save(albums);
  app.db().newQuery(
    "CREATE TRIGGER lemo_album_append BEFORE UPDATE OF photo ON owned_albums " +
    "WHEN NEW.photo != OLD.photo AND (" +
    "json_array_length(NEW.photo) <= json_array_length(OLD.photo) OR json_array_length(NEW.photo) > 9 OR " +
    "EXISTS(SELECT 1 FROM json_each(OLD.photo) oldfile WHERE json_extract(NEW.photo, '$[' || oldfile.key || ']') IS NOT oldfile.value)) " +
    "BEGIN SELECT RAISE(ABORT, '图集已更新，请刷新后再添加'); END"
  ).execute();
}, app => {
  app.db().newQuery("DROP TRIGGER IF EXISTS lemo_album_append").execute();
  const albums = app.findCollectionByNameOrId("owned_albums");
  albums.updateRule = null;
  app.save(albums);
});
