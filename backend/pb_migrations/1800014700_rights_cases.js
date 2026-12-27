// 保留 v1 回执和处置记录。文件摘要、违规和补证只进内部表。
migrate(
  (app) => {
    const sql = (s) => app.db().newQuery(s).execute();
    const c = app.findCollectionByNameOrId("mod_parts");
    c.fields.add(new TextField({ name: "rightsReview", max: 30 }));
    c.fields.add(new TextField({ name: "clientSha", hidden: true, max: 64 }));
    app.save(c);
    sql("ALTER TABLE lemo_claims ADD COLUMN verdict TEXT NOT NULL DEFAULT ''");
    sql("ALTER TABLE lemo_claims ADD COLUMN due INTEGER NOT NULL DEFAULT 0");
    sql(
      "UPDATE lemo_claims SET due=updated+CASE WHEN state='待复核' THEN 172800000 ELSE 86400000 END WHERE state NOT IN ('已结案','已解除限制')",
    );
    sql("CREATE INDEX lemo_claim_due ON lemo_claims(due)");
    sql(
      "CREATE TABLE lemo_fingerprints(target TEXT,objectKey TEXT,sha TEXT,token TEXT,bytes INTEGER,verified INTEGER,created INTEGER,PRIMARY KEY(target,objectKey))",
    );
    sql(
      "CREATE TABLE lemo_strikes(id TEXT PRIMARY KEY,owner TEXT,incident TEXT,created INTEGER,days INTEGER,active INTEGER)",
    );
    sql("CREATE INDEX lemo_strike_owner ON lemo_strikes(owner,active,created)");
    sql("CREATE INDEX lemo_strike_hash ON lemo_strikes(incident,active)");
    sql(
      "CREATE TABLE lemo_rights_notices(seq INTEGER PRIMARY KEY,recipient TEXT,caseId TEXT,message TEXT,created INTEGER,seen INTEGER DEFAULT 0)",
    );
    sql("CREATE INDEX lemo_notice_owner ON lemo_rights_notices(recipient,seq)");
    sql(
      "CREATE TABLE lemo_rights_review_log(seq INTEGER PRIMARY KEY,target TEXT,objectKey TEXT,action TEXT,note TEXT,actor TEXT,created INTEGER)",
    );
    sql("CREATE TABLE lemo_rights_digest(day TEXT PRIMARY KEY,created INTEGER)");
    sql(`CREATE TRIGGER lemo_new_case AFTER INSERT ON lemo_claims BEGIN
 UPDATE lemo_claims SET due=NEW.created+86400000 WHERE id=NEW.id;
 INSERT INTO lemo_rights_notices(recipient,caseId,message,created) VALUES('@staff',NEW.id,'收到新版权投诉',NEW.created); END`);
    sql(`CREATE TRIGGER lemo_file_review BEFORE UPDATE ON mod_parts WHEN NEW.rightsReview='match' AND NEW.status='published' AND OLD.status!='published'
 BEGIN SELECT RAISE(ABORT,'file requires copyright review'); END`);
  },
  (app) => {
    const sql = (s) => app.db().newQuery(s).execute();
    sql("DROP TRIGGER lemo_file_review");
    sql("DROP TRIGGER lemo_new_case");
    sql("DROP INDEX lemo_claim_due");
    for (const col of ["verdict", "due"]) sql("ALTER TABLE lemo_claims DROP COLUMN " + col);
    for (const table of [
      "lemo_fingerprints",
      "lemo_strikes",
      "lemo_rights_notices",
      "lemo_rights_review_log",
      "lemo_rights_digest",
    ])
      sql("DROP TABLE " + table);
    const c = app.findCollectionByNameOrId("mod_parts");
    for (const f of ["rightsReview", "clientSha"]) c.fields.removeByName(f);
    app.save(c);
  },
);
