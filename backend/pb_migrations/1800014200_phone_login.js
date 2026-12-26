/// <reference path="../pb_data/types.d.ts" />
// 只索引通过短信登录入口创建的普通账号。旧绑定允许一号多账号，不能据此签发登录令牌。
migrate(
  app => {
    app.db().newQuery(`CREATE TABLE lemo_phone_login (
    phoneKey TEXT PRIMARY KEY NOT NULL,
    owner TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE
    )`).execute();
  },
  app => {
    const count = new DynamicModel({ n: 0 });
    app.db().newQuery("SELECT count(*) n FROM lemo_phone_login").one(count);
    if (count.n) throw new Error("已有手机号登录账号，请先迁移登录方式");
    app.db().newQuery("DROP TABLE lemo_phone_login").execute();
  },
);
