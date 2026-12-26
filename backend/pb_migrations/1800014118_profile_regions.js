/// <reference path="../pb_data/types.d.ts" />
// 独立内部表。每账号至多一行，不加入可被用户直接编辑的资料字段。
migrate(
  (app) => {
    const run = sql => app.db().newQuery(sql).execute();
    run("CREATE TABLE lemo_profile_regions (owner TEXT PRIMARY KEY, code TEXT NOT NULL, at INTEGER NOT NULL)");
    run("CREATE INDEX lemo_regions_expire ON lemo_profile_regions(at)");
    run("CREATE TRIGGER lemo_regions_delete AFTER DELETE ON users BEGIN DELETE FROM lemo_profile_regions WHERE owner=OLD.id; END");
    run(`CREATE TRIGGER lemo_regions_change AFTER UPDATE OF youthBand,servicePaused,accountClass ON users
      WHEN NEW.youthBand<>'adult' OR NEW.servicePaused OR NEW.accountClass IN ('sample','test')
      BEGIN DELETE FROM lemo_profile_regions WHERE owner=OLD.id; END`);
  },
  (app) => {
    const run = sql => app.db().newQuery(sql).execute();
    run("DROP TRIGGER lemo_regions_change");
    run("DROP TRIGGER lemo_regions_delete");
    run("DROP TABLE lemo_profile_regions");
  },
);
