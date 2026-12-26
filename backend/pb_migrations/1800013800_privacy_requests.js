/// <reference path="../pb_data/types.d.ts" />
// 仅专用路由可访问，不建立可订阅的 PocketBase 集合。
migrate(
  (app) => {
    const run = (sql) => app.db().newQuery(sql).execute();
    run(`CREATE TABLE lemo_privacy_requests (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL,
    status TEXT NOT NULL, revision INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
  )`);
    run(
      "CREATE INDEX lemo_privacy_owner ON lemo_privacy_requests(owner,updated,id)",
    );
    run(
      "CREATE INDEX lemo_privacy_queue ON lemo_privacy_requests(status,updated,id)",
    );
    run(`CREATE UNIQUE INDEX lemo_privacy_open ON lemo_privacy_requests(owner,kind,scope)
    WHERE status NOT IN ('completed','declined','withdrawn')`);
    run(`CREATE TABLE lemo_privacy_events (
    ticket TEXT NOT NULL REFERENCES lemo_privacy_requests(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
    message TEXT NOT NULL, internal TEXT NOT NULL, created INTEGER NOT NULL,
    PRIMARY KEY(ticket,revision)
  )`);
  },
  (app) => {
    const row = new DynamicModel({ n: 0 });
    app.db().newQuery("SELECT count(*) n FROM lemo_privacy_requests").one(row);
    if (row.n) throw Error("仍有个人信息申请及留存记录，禁止有损回退");
    app.db().newQuery("DROP TABLE lemo_privacy_events").execute();
    app.db().newQuery("DROP TABLE lemo_privacy_requests").execute();
  },
);
