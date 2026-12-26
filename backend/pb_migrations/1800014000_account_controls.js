/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    const old = "(isBanned != true || bannedUntil < @now)";
    if (String(users.authRule) !== old) throw Error("请先核对现有登录条件");
    users.fields.add(new TextField({ name: "accountClass", hidden: true, max: 12 }));
    users.fields.add(new BoolField({ name: "servicePaused", hidden: true }));
    users.fields.add(new NumberField({ name: "classRevision", hidden: true, onlyInt: true }));
    users.fields.add(new BoolField({ name: "platformSample" }));
    users.authRule = old + " && servicePaused != true";
    app.save(users);
    // 拒绝并发旧快照写回停用前的状态。禁止给管理账号停用或同时提权。
    app
      .db()
      .newQuery(
        `CREATE TRIGGER lemo_account_control_guard BEFORE UPDATE ON users
 WHEN NEW.classRevision < OLD.classRevision
 OR ((NEW.accountClass<>OLD.accountClass OR NEW.servicePaused<>OLD.servicePaused) AND NEW.classRevision<>OLD.classRevision+1)
 OR NEW.platformSample<>(NEW.accountClass='sample')
 OR (NEW.servicePaused AND NEW.accountClass NOT IN ('sample','test'))
 OR ((NEW.isAdmin OR NEW.official) AND NEW.accountClass IN ('sample','test'))
 BEGIN SELECT RAISE(ABORT,'account state conflict'); END`,
      )
      .execute();
  },
  (app) => {
    const row = new DynamicModel({ n: 0 });
    app
      .db()
      .newQuery("SELECT count(*) n FROM users WHERE classRevision<>0 OR accountClass<>'' OR servicePaused=1")
      .one(row);
    if (row.n) throw Error("已有分类记录，禁止有损回退");
    const users = app.findCollectionByNameOrId("users");
    const old = "(isBanned != true || bannedUntil < @now)";
    if (String(users.authRule) !== old + " && servicePaused != true") throw Error("登录条件已变更");
    app.db().newQuery("DROP TRIGGER IF EXISTS lemo_account_control_guard").execute();
    users.authRule = old;
    for (const f of ["accountClass", "servicePaused", "classRevision", "platformSample"])
      users.fields.removeByName(f);
    app.save(users);
  },
);
