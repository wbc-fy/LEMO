/// <reference path="../pb_data/types.d.ts" />
// 不复用 verified（邮箱验证）。验证码不落盘，短期挑战只记录带密钥的摘要。
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new TextField({ name: "smsReceipt", hidden: true, max: 256 }));
  app.save(users);
  app.db().newQuery("CREATE TABLE lemo_sms (digest TEXT PRIMARY KEY, nonce TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0)").execute();
}, (app) => {
  app.db().newQuery("DROP TABLE IF EXISTS lemo_sms").execute();
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("smsReceipt");
  app.save(users);
});
