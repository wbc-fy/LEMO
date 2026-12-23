// 只认启用后由服务端打标的新稿。回滚保留预扣账本，避免当月重复获得额度。
migrate(
  (app) => {
    for (const name of [
      "posts",
      "comments",
      "users",
      "owned_models",
      "virtual_collectibles",
      "owned_albums",
      "collection_sets",
    ]) {
      const col = app.findCollectionByNameOrId(name);
      col.fields.add(new TextField({ name: "aiTicket", hidden: true, max: 64 }));
      col.addIndex("idx_ai_" + name, false, "aiTicket", "aiTicket != ''");
      app.save(col);
    }
    app
      .db()
      .newQuery(
        "CREATE TABLE IF NOT EXISTS lemo_green_jobs(ticket TEXT PRIMARY KEY,kind TEXT,record TEXT,version TEXT,month TEXT,cents INTEGER,at INTEGER,state TEXT,nonce TEXT)",
      )
      .execute();
    app.db().newQuery("CREATE INDEX IF NOT EXISTS lemo_green_month ON lemo_green_jobs(month)").execute();
  },
  (app) => {
    for (const name of [
      "posts",
      "comments",
      "users",
      "owned_models",
      "virtual_collectibles",
      "owned_albums",
      "collection_sets",
    ]) {
      const col = app.findCollectionByNameOrId(name);
      col.removeIndex("idx_ai_" + name);
      col.fields.removeByName("aiTicket");
      app.save(col);
    }
  },
);
