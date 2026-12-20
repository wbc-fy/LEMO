/// <reference path="../pb_data/types.d.ts" />
// 仅经自定义路由读写，查询凭据只存摘要。公开查询不得回显原文或管理员身份。
migrate(app => {
  app.db().newQuery("CREATE TABLE lemo_tickets (id TEXT PRIMARY KEY, proof TEXT NOT NULL UNIQUE, detail TEXT NOT NULL, created INTEGER NOT NULL, reply TEXT NOT NULL DEFAULT '', reviewer TEXT NOT NULL DEFAULT '', resolved INTEGER NOT NULL DEFAULT 0)").execute();
  app.db().newQuery("CREATE INDEX lemo_tickets_pending ON lemo_tickets(resolved,created)").execute();
}, app => {
  app.db().newQuery("DROP TABLE IF EXISTS lemo_tickets").execute();
});
