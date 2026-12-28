// 国内身份桥。只保存授权版本、专用编号与短期凭证摘要，不开放集合接口。
migrate((app) => {
  const sql = (s) => app.db().newQuery(s).execute();
  sql(`CREATE TABLE lemo_community_consent (
    owner TEXT PRIMARY KEY, subject TEXT NOT NULL UNIQUE, revision TEXT NOT NULL,
    accepted INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0
  )`);
  sql(`CREATE TABLE lemo_community_tickets (
    digest TEXT PRIMARY KEY, owner TEXT NOT NULL, login TEXT NOT NULL,
    credential TEXT NOT NULL, revision TEXT NOT NULL, stage TEXT NOT NULL, expires INTEGER NOT NULL
  )`);
  sql("CREATE INDEX lemo_community_owner ON lemo_community_tickets(owner,login)");
  sql("CREATE INDEX lemo_community_expiry ON lemo_community_tickets(expires)");
  sql(`CREATE TRIGGER lemo_community_account_delete AFTER DELETE ON users BEGIN
    DELETE FROM lemo_community_tickets WHERE owner=OLD.id;
    DELETE FROM lemo_community_consent WHERE owner=OLD.id;
  END`);
}, (app) => {
  const row = new DynamicModel({ n: 0 });
  app.db().newQuery("SELECT count(*) n FROM lemo_community_consent").one(row);
  if (row.n) throw new Error("已存在国际社区授权记录，请先停用入口并按保留规则处理，禁止直接降级");
  for (const stmt of ["DROP TRIGGER lemo_community_account_delete","DROP TABLE lemo_community_tickets","DROP TABLE lemo_community_consent"])
    app.db().newQuery(stmt).execute();
});
