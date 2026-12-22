/// <reference path="../pb_data/types.d.ts" />
// 独立于公开集合。回执仅存摘要，处置事件随工单到期清理。
migrate(
  (app) => {
    app
      .db()
      .newQuery(
        `CREATE TABLE lemo_tickets (
    id TEXT PRIMARY KEY, proof TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
    detail TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', revision INTEGER NOT NULL DEFAULT 0,
    appeal TEXT NOT NULL DEFAULT '', decision TEXT NOT NULL DEFAULT '',
    reply TEXT NOT NULL DEFAULT ''
  )`,
      )
      .execute();
    app.db().newQuery("CREATE INDEX lemo_ticket_queue ON lemo_tickets(status,updated)").execute();
    app
      .db()
      .newQuery(
        `CREATE TABLE lemo_ticket_events (
    ticket TEXT NOT NULL REFERENCES lemo_tickets(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL,
    decision TEXT NOT NULL, note TEXT NOT NULL, reply TEXT NOT NULL,
    PRIMARY KEY(ticket,revision)
  )`,
      )
      .execute();
    // 不复制正文或私信。记录封禁到期、人工解封与下架恢复等实际状态变化。
    app
      .db()
      .newQuery(
        `CREATE TABLE lemo_safety_changes (
    seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL,
    previous TEXT NOT NULL, current TEXT NOT NULL, created INTEGER NOT NULL
  )`,
      )
      .execute();
    app.db().newQuery("CREATE INDEX lemo_changes_created ON lemo_safety_changes(created)").execute();
    app
      .db()
      .newQuery(
        `CREATE TRIGGER lemo_safety_users AFTER UPDATE OF isBanned,bannedUntil ON users
    WHEN NEW.isBanned<>OLD.isBanned OR (NEW.isBanned=1 AND NEW.bannedUntil<>OLD.bannedUntil)
    BEGIN INSERT INTO lemo_safety_changes(kind,target,previous,current,created)
    VALUES('users',NEW.id,CASE WHEN OLD.isBanned THEN '封禁 '||OLD.bannedUntil ELSE '正常' END,
      CASE WHEN NEW.isBanned THEN '封禁 '||NEW.bannedUntil ELSE '正常' END,unixepoch()*1000); END`,
      )
      .execute();
    for (const table of ["posts", "mod_parts"]) {
      app
        .db()
        .newQuery(
          `CREATE TRIGGER lemo_safety_${table} AFTER UPDATE OF status ON ${table}
      WHEN NEW.status<>OLD.status AND (NEW.status IN ('removed','hidden','rejected')
        OR OLD.status IN ('removed','hidden','rejected'))
      BEGIN INSERT INTO lemo_safety_changes(kind,target,previous,current,created)
      VALUES('${table}',NEW.id,OLD.status,NEW.status,unixepoch()*1000); END`,
        )
        .execute();
    }
  },
  (app) => {
    for (const table of ["users", "posts", "mod_parts"])
      app
        .db()
        .newQuery("DROP TRIGGER IF EXISTS lemo_safety_" + table)
        .execute();
    app.db().newQuery("DROP TABLE IF EXISTS lemo_safety_changes").execute();
    app.db().newQuery("DROP TABLE IF EXISTS lemo_ticket_events").execute();
    app.db().newQuery("DROP TABLE IF EXISTS lemo_tickets").execute();
  },
);
