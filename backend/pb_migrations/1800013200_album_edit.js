/// <reference path="../pb_data/types.d.ts" />
// 柜主可清空图集保留名称。旧的只追加触发器改为比较版本，防止并发覆盖。
migrate(app => {
  app.db().newQuery("DROP TRIGGER IF EXISTS lemo_album_append").execute();
  const albums = app.findCollectionByNameOrId("owned_albums");
  albums.fields.getByName("photo").required = false;
  albums.fields.add(new NumberField({name:"revision", onlyInt:true, hidden:true}));
  app.save(albums);
  app.db().newQuery(
    "CREATE TRIGGER lemo_album_revision BEFORE UPDATE ON owned_albums " +
    "WHEN NEW.revision != OLD.revision + 1 " +
    "BEGIN SELECT RAISE(ABORT, '图集已更新，请刷新'); END"
  ).execute();
}, app => {
  app.db().newQuery("DROP TRIGGER IF EXISTS lemo_album_revision").execute();
  const albums = app.findCollectionByNameOrId("owned_albums");
  albums.fields.removeByName("revision");
  albums.fields.getByName("photo").required = true;
  app.save(albums);
  app.db().newQuery(
    "CREATE TRIGGER lemo_album_append BEFORE UPDATE OF photo ON owned_albums " +
    "WHEN NEW.photo != OLD.photo AND (json_array_length(NEW.photo) <= json_array_length(OLD.photo) OR json_array_length(NEW.photo) > 9 OR " +
    "EXISTS(SELECT 1 FROM json_each(OLD.photo) f WHERE json_extract(NEW.photo, '$[' || f.key || ']') IS NOT f.value)) " +
    "BEGIN SELECT RAISE(ABORT, '图集已更新，请刷新后再添加'); END"
  ).execute();
});
