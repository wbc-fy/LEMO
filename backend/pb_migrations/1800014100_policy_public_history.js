/// <reference path="../pb_data/types.d.ts" />
// 注册时确认的政策版本与账号同生共灭。创建时间由 PB 写入。旧账号留空。
// 仅在原公开文字发生变化或撤下时保存上一个版本，当前内容仍由业务表保存。
// 不建立 PB 集合，不增加对外查询接口。私信、附件、草稿、待审文字不进入此表。
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new TextField({ name: "signupPolicy", hidden: true, max: 24 }));
    app.save(users);
    const run = (sql) => app.db().newQuery(sql).execute();
    run(`CREATE TABLE lemo_public_history (
      seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL,
      author TEXT NOT NULL, originalCreated TEXT NOT NULL, changed INTEGER NOT NULL, action TEXT NOT NULL,
      previous TEXT NOT NULL
    )`);
    run("CREATE INDEX lemo_history_target ON lemo_public_history(kind,target,changed)");
    run("CREATE INDEX lemo_history_expiry ON lemo_public_history(changed)");

    // 仅白名单列进入快照。附件只记录站内文件名，不拼接临时地址或凭据。
    const publicComment = `OLD.reviewKey='' AND (
      (OLD.targetType IN ('','post') AND EXISTS (
        SELECT 1 FROM posts p WHERE p.legacyId=OLD.postId AND p.status='published'
        AND (OLD.postRecord='' OR OLD.postRecord=p.id))) OR
      (OLD.targetType='kit' AND EXISTS (SELECT 1 FROM kits WHERE id=OLD.kitRecord)) OR
      (OLD.targetType='mod_part' AND EXISTS (
        SELECT 1 FROM mod_parts WHERE id=OLD.partRecord AND status='published')) OR
      (OLD.targetType='owned' AND EXISTS (
        SELECT 1 FROM owned_models WHERE id=OLD.ownedRecord AND isPublic=1 AND reviewKey=''))
    )`;
    for (const [kind, fields, visible, hidden] of [
      ["posts", ["title","excerpt","tags","photo"], "OLD.status='published'", "NEW.status<>'published'"],
      ["mod_parts", ["title","intro","fitText"], "OLD.status='published'", "NEW.status<>'published'"],
      ["comments", ["text","postId","targetType"], publicComment, "NEW.reviewKey<>''"],
    ]) {
      // JSON 字段在 SQLite 有时是 BLOB，转 TEXT 后再存，避免无关写入中断。
      const snapshot = fields.map((f) => "'" + f + "',CAST(OLD." + f + " AS TEXT)").join(",");
      const changed = fields.map((f) => "OLD." + f + " IS NOT NEW." + f).join(" OR ");
      for (const event of ["UPDATE", "DELETE"]) {
        const update = event === "UPDATE";
        const when = update ? " AND (" + hidden + " OR " + changed + ")" : "";
        const action = update ? "CASE WHEN " + hidden + " THEN 'withdraw' ELSE 'edit' END" : "'delete'";
        run(`CREATE TRIGGER lemo_history_${kind}_${event} AFTER ${event} ON ${kind}
          WHEN (${visible})${when}
          BEGIN
            INSERT INTO lemo_public_history(kind,target,author,originalCreated,changed,action,previous)
            VALUES('${kind}',OLD.id,OLD.authorId,COALESCE(OLD.created,''),
              CAST(round(unixepoch('subsec')*1000) AS INTEGER),${action},json_object(${snapshot}));
          END`);
      }
    }
  },
  (app) => {
    const row = new DynamicModel({ used: 0 });
    app.db().newQuery(`SELECT EXISTS(SELECT 1 FROM lemo_public_history)
      OR EXISTS(SELECT 1 FROM users WHERE signupPolicy<>'') AS used`).one(row);
    if (row.used) throw Error("已有注册确认或公开历史，禁止有损回退");
    for (const kind of ["posts", "comments", "mod_parts"])
      for (const event of ["UPDATE", "DELETE"])
        app.db().newQuery("DROP TRIGGER lemo_history_" + kind + "_" + event).execute();
    app.db().newQuery("DROP TABLE lemo_public_history").execute();
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("signupPolicy");
    app.save(users);
  },
);
