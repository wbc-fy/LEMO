// 证明和联系方式只留在私表。声明历史随业务记录在同一 SQL 事务内写入。
migrate(
  (app) => {
    const sql = (s) => app.db().newQuery(s).execute();
    sql(`CREATE TABLE lemo_rights_history(seq INTEGER PRIMARY KEY, kind TEXT, target TEXT, stamp TEXT)`);
    sql(`CREATE TABLE lemo_claims(id TEXT PRIMARY KEY, proof TEXT UNIQUE, kind TEXT, target TEXT, owner TEXT,
    identity TEXT, contact TEXT, work TEXT, evidence TEXT, snapshot TEXT, created INTEGER,
    revision INTEGER DEFAULT 0, hold TEXT DEFAULT '', state TEXT DEFAULT '待核验', reply TEXT DEFAULT '',
    counter TEXT DEFAULT '', updated INTEGER)`);
    sql("CREATE INDEX lemo_claim_owner ON lemo_claims(owner,updated)");
    sql("CREATE UNIQUE INDEX lemo_claim_hold ON lemo_claims(kind,target) WHERE hold!=''");
    sql(
      "CREATE TABLE lemo_claim_log(id TEXT, revision INTEGER, actor TEXT, action TEXT, note TEXT, reply TEXT, created INTEGER, PRIMARY KEY(id,revision))",
    );
    for (const name of ["posts", "mod_parts"]) {
      const c = app.findCollectionByNameOrId(name);
      c.fields.add(new TextField({ name: "rightsStamp", hidden: true, max: 5000 }));
      if (name === "mod_parts") {
        c.fields.add(new TextField({ name: "usageGrant", max: 20 }));
        c.fields.add(new BoolField({ name: "rightsPaused" }));
      }
      app.save(c);
      for (const op of ["INSERT", "UPDATE"])
        sql(`CREATE TRIGGER rights_${name}_${op} AFTER ${op} ON ${name}
      WHEN NEW.rightsStamp!='' ${op === "UPDATE" ? "AND OLD.rightsStamp!=NEW.rightsStamp" : ""}
      BEGIN INSERT INTO lemo_rights_history(kind,target,stamp) VALUES('${name}',NEW.id,NEW.rightsStamp); END`);
    }
    // 覆盖普通 API、同步和后台其他恢复通道。先解除处置再恢复，同事务失败自动回滚。
    for (const [name, condition] of [
      ["posts", "NEW.status!='removed' OR NEW.board!='广场'"],
      ["owned_models", "NEW.isPublic=1"],
      ["mod_parts", "NEW.rightsPaused=0 OR (hold='hide' AND NEW.status!='hidden')"],
    ])
      sql(`CREATE TRIGGER hold_${name} BEFORE UPDATE ON ${name} WHEN EXISTS(
    SELECT 1 FROM lemo_claims WHERE kind='${name}' AND target=OLD.id AND hold!='' AND (${condition}))
    BEGIN SELECT RAISE(ABORT,'copyright hold'); END`);
  },
  (app) => {
    const sql = (s) => app.db().newQuery(s).execute();
    for (const name of ["posts", "mod_parts", "owned_models"]) {
      sql("DROP TRIGGER hold_" + name);
      if (name === "owned_models") continue;
      for (const op of ["INSERT", "UPDATE"]) sql("DROP TRIGGER rights_" + name + "_" + op);
      const c = app.findCollectionByNameOrId(name);
      for (const f of name === "posts" ? ["rightsStamp"] : ["rightsStamp", "usageGrant", "rightsPaused"])
        c.fields.removeByName(f);
      app.save(c);
    }
    for (const name of ["lemo_claim_log", "lemo_claims", "lemo_rights_history"]) sql("DROP TABLE " + name);
  },
);
