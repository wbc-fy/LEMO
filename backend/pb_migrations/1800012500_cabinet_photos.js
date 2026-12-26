// 仅内部事务能绑定照片。独立账本同时记录尚未提交的草稿，便于超时回收。
migrate(
  (app) => {
    for (const name of ["owned_models", "virtual_collectibles"]) {
      const c = app.findCollectionByNameOrId(name);
      c.fields.add(new TextField({ name: "cloudPhotos", max: 1024 }));
      for (const k of ["createRule", "updateRule"]) {
        if (c[k] != null) c[k] = "(" + c[k] + ") && @request.body.cloudPhotos:isset = false";
      }
      app.save(c);
    }
    app
      .db()
      .newQuery(
        "CREATE TABLE cabinet_objects (id TEXT PRIMARY KEY, owner TEXT NOT NULL, sizes TEXT NOT NULL, bytes INTEGER NOT NULL, target TEXT DEFAULT '', created INTEGER NOT NULL)",
      )
      .execute();
    app.db().newQuery("CREATE INDEX cabinet_objects_owner ON cabinet_objects(owner)").execute();
  },
  (app) => {
    for (const name of ["owned_models", "virtual_collectibles"]) {
      const c = app.findCollectionByNameOrId(name);
      for (const k of ["createRule", "updateRule"]) {
        if (c[k]) c[k] = c[k].replace(/^\(([\s\S]*)\) && @request.body.cloudPhotos:isset = false$/, "$1");
      }
      c.fields.removeByName("cloudPhotos");
      app.save(c);
    }
    app.db().newQuery("DROP TABLE cabinet_objects").execute();
  },
);
