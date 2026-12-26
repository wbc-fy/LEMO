/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new TextField({ name: "youthBand", hidden: true, max: 12 }));
    app.save(users);
    const sql = (s) => app.db().newQuery(s).execute();
    sql(`CREATE TABLE lemo_youth (
 owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 ref TEXT UNIQUE NOT NULL, guardian TEXT NOT NULL DEFAULT '', state TEXT NOT NULL,
 code TEXT NOT NULL DEFAULT '', expires INTEGER NOT NULL DEFAULT 0,
 cap INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL)`);
    sql("CREATE INDEX lemo_youth_guardian ON lemo_youth(guardian,state)");
    sql(`CREATE TABLE lemo_youth_time (
 owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 day TEXT NOT NULL, used INTEGER NOT NULL, series INTEGER NOT NULL, untilMs INTEGER NOT NULL)`);
    sql(`CREATE TABLE lemo_youth_events (
 id INTEGER PRIMARY KEY, ref TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
 at INTEGER NOT NULL, version TEXT NOT NULL, minutes INTEGER NOT NULL)`);
    sql("CREATE INDEX lemo_youth_at ON lemo_youth_events(at)");
  },
  (app) => {
    const row = new DynamicModel({ n: 0 });
    app
      .db()
      .newQuery(
        "SELECT (SELECT count(*) FROM users WHERE youthBand!='')+(SELECT count(*) FROM lemo_youth_events)+(SELECT count(*) FROM lemo_youth) n",
      )
      .one(row);
    if (row.n) throw Error("已有分龄或监护记录，禁止有损回退");
    for (const t of ["lemo_youth_events", "lemo_youth_time", "lemo_youth"])
      app
        .db()
        .newQuery("DROP TABLE " + t)
        .execute();
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("youthBand");
    app.save(users);
  },
);
