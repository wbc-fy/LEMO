// 使用独立 SQL 表，客户端无集合写入权限。回退不公开任何排队内容。
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId("mod_parts");
    const field = col.fields.getByName("status");
    field.values = Array.from(field.values).concat("pending");
    app.save(col);
    app
      .db()
      .newQuery(
        "CREATE TABLE lemo_patrol_config(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, settings TEXT NOT NULL)",
      )
      .execute();
    app
      .db()
      .newQuery(
        "CREATE TABLE IF NOT EXISTS lemo_patrol_log(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, scope TEXT NOT NULL, note TEXT NOT NULL, detail TEXT NOT NULL)",
      )
      .execute();
    app.db().newQuery("CREATE INDEX IF NOT EXISTS lemo_patrol_at ON lemo_patrol_log(at)").execute();
  },
  (app) => {
    app.db().newQuery("UPDATE mod_parts SET status='draft' WHERE status='pending'").execute();
    const col = app.findCollectionByNameOrId("mod_parts");
    const field = col.fields.getByName("status");
    field.values = Array.from(field.values).filter((x) => x !== "pending");
    app.save(col);
    app.db().newQuery("DROP TABLE lemo_patrol_config").execute();
    // 保留历史记录，回退时不销毁审计证据。
  },
);
