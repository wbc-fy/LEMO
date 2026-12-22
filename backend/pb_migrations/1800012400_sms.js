/// <reference path="../pb_data/types.d.ts" />
// 不复用 verified（邮箱验证）。验证码不落盘，短期挑战只记录带密钥的摘要。
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new TextField({ name: "smsReceipt", hidden: true, max: 256 }));
  app.save(users);
  app.db().newQuery("CREATE TABLE lemo_sms (phone TEXT UNIQUE NOT NULL, digest TEXT PRIMARY KEY, nonce TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0)").execute();
}, (app) => {
  // 关开关即可恢复原注册流程。已核验的账号不能因 down 后再 up 变成未绑定。
  const retained = new DynamicModel({ found: 0 });
  app.db().newQuery("SELECT EXISTS(SELECT 1 FROM users WHERE smsReceipt <> '') AS found").one(retained);
  if (Number(retained.found) !== 0)
    throw new Error("SMS_RECEIPTS_PRESENT：已有手机号核验记录，请关闭短信开关并保留字段");
  app.db().newQuery("DROP TABLE IF EXISTS lemo_sms").execute();
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("smsReceipt");
  app.save(users);
});
